-- Prompt 2 (suite) : empreinte de contenu calculée par la base, signature vérifiable,
-- garde de prix à la commande, facture de solde.

-- ---------------------------------------------------------------------------
-- Empreinte du contenu du contrat : sha256 du jsonb figé, calculée à l'insertion (non modifiable ensuite)
-- ---------------------------------------------------------------------------
alter table public.contracts add column content_hash text;

create function public.contracts_set_hash()
returns trigger language plpgsql as $$
begin
  new.content_hash := encode(sha256(convert_to(new.body_snapshot::text, 'UTF8')), 'hex');
  return new;
end $$;
create trigger contracts_set_hash_trg before insert on public.contracts
  for each row execute function public.contracts_set_hash();

create or replace function public.contracts_guard()
returns trigger language plpgsql as $$
begin
  if new.content_hash is distinct from old.content_hash then
    raise exception 'empreinte du contrat immuable' using errcode = 'P0001';
  end if;
  if old.status = 'signe' and (
       new.body_snapshot is distinct from old.body_snapshot
    or new.signed_at is distinct from old.signed_at
    or new.signer_name is distinct from old.signer_name
    or new.signature_hash is distinct from old.signature_hash
    or new.terms_version is distinct from old.terms_version
    or new.deposit_percent is distinct from old.deposit_percent
  ) then
    raise exception 'contrat signé : contenu immuable' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Signature électronique simple : signature_hash = sha256(empreinte | nom | horodatage UTC)
-- calculé par la base avec son propre horodatage : vérifiable à tout moment à partir des colonnes stockées.
-- ---------------------------------------------------------------------------
drop function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, text, int);
drop function public.sign_contract(uuid, text, text, text, text);

create function public.sign_contract(
  p_contract_id uuid, p_signer_name text, p_ip_hash text, p_actor text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.contracts%rowtype;
  v_total bigint;
  v_currency text;
  v_lead uuid;
  v_label text;
  v_deposit bigint;
  v_invoice uuid;
  v_signed_at timestamptz := now();
  v_name text := trim(coalesce(p_signer_name, ''));
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into c from public.contracts where id = p_contract_id for update;
  if not found then raise exception 'contrat introuvable' using errcode = 'P0002'; end if;

  if c.status = 'signe' then
    select id into v_invoice from public.invoices where contract_id = c.id and kind = 'acompte';
    return v_invoice;
  end if;
  if c.status <> 'envoye' then
    raise exception 'contrat non signable (statut %)', c.status using errcode = 'P0001';
  end if;
  if length(v_name) < 2 then
    raise exception 'nom du signataire requis' using errcode = 'P0001';
  end if;

  if c.quote_id is not null then
    select total_cents, currency, lead_id, number into v_total, v_currency, v_lead, v_label
    from public.quotes where id = c.quote_id;
  else
    select total_cents, currency, null::uuid, number into v_total, v_currency, v_lead, v_label
    from public.orders where id = c.order_id;
  end if;

  update public.contracts set
    status = 'signe',
    signed_at = v_signed_at,
    signer_name = v_name,
    signer_ip_hash = p_ip_hash,
    signature_hash = encode(sha256(convert_to(
      c.content_hash || '|' || v_name || '|' || to_char(v_signed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'UTF8')), 'hex')
  where id = c.id;

  v_deposit := round(v_total * c.deposit_percent / 100.0)::bigint;
  if v_deposit > 0 then
    insert into public.invoices (client_id, contract_id, order_id, kind, status, currency, total_cents, due_date)
    values (c.client_id, c.id, c.order_id, 'acompte', 'emise', v_currency, v_deposit,
            (now() at time zone 'Indian/Antananarivo')::date)
    returning id into v_invoice;
    insert into public.invoice_lines (invoice_id, label, qty, unit_price_cents)
    values (v_invoice,
            jsonb_build_object('fr', 'Acompte ' || c.deposit_percent || ' % - ' || v_label,
                               'en', 'Deposit ' || c.deposit_percent || '% - ' || v_label,
                               'mg', 'Tombon-trosa aloha ' || c.deposit_percent || ' % - ' || v_label),
            1, v_deposit);
  else
    -- Sans acompte, l'horloge démarre à la signature.
    update public.contracts set clock_start_at = v_signed_at where id = c.id;
    perform public.start_first_lot_clock(c.id);
  end if;

  if v_lead is not null then
    update public.leads set status = 'gagne' where id = v_lead;
  end if;
  return v_invoice;
end $$;

-- ---------------------------------------------------------------------------
-- Commande directe : mêmes garanties, plus une garde de prix (le total affiché doit être le total facturé)
-- ---------------------------------------------------------------------------
create function public.create_order(
  p_client jsonb, p_items jsonb, p_brief jsonb, p_locale text, p_idempotency_key text,
  p_token_hash text, p_terms_version text, p_body jsonb, p_signer_name text,
  p_ip_hash text, p_deposit_percent int, p_expected_total_cents bigint
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_existing public.orders%rowtype;
  v_client uuid;
  v_order uuid;
  v_number text;
  v_contract uuid;
  v_invoice uuid;
  v_total bigint := 0;
  v_lot int := 0;
  it jsonb;
  s public.services%rowtype;
  v_qty int;
  v_kv record;
begin
  perform set_config('app.actor', 'client:' || coalesce(p_client ->> 'email', '?'), true);

  if p_idempotency_key is null or length(p_idempotency_key) < 16 then
    raise exception 'clé d''idempotence requise' using errcode = 'P0001';
  end if;
  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    select id into v_contract from public.contracts where order_id = v_existing.id;
    select id into v_invoice from public.invoices where order_id = v_existing.id and kind = 'acompte';
    return jsonb_build_object('created', false, 'order_id', v_existing.id, 'number', v_existing.number,
                              'contract_id', v_contract, 'invoice_id', v_invoice);
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'panier vide' using errcode = 'P0001';
  end if;
  if p_deposit_percent not between 0 and 100 then
    raise exception 'pourcentage d''acompte invalide' using errcode = 'P0001';
  end if;

  -- Total recalculé à partir de la table services, avant toute écriture.
  for it in select * from jsonb_array_elements(p_items) loop
    select * into s from public.services where code = it ->> 'code' and active and orderable;
    if not found or s.price_mga is null then
      raise exception 'forfait non commandable : %', it ->> 'code' using errcode = 'P0001';
    end if;
    v_qty := coalesce((it ->> 'qty')::int, 1);
    if v_qty < 1 or v_qty > 10 then
      raise exception 'quantité invalide' using errcode = 'P0001';
    end if;
    v_total := v_total + s.price_mga * 100 * v_qty;
  end loop;
  if p_expected_total_cents is not null and v_total <> p_expected_total_cents then
    raise exception 'prix modifié depuis l''affichage' using errcode = 'P0001';
  end if;

  select id into v_client from public.clients where lower(email) = lower(p_client ->> 'email');
  if v_client is null then
    insert into public.clients (name, organisation, email, phone, country)
    values (p_client ->> 'name', nullif(p_client ->> 'organisation', ''), p_client ->> 'email',
            nullif(p_client ->> 'phone', ''), nullif(p_client ->> 'country', ''))
    returning id into v_client;
  end if;

  insert into public.orders (client_id, source, status, currency, locale, total_cents, deposit_percent, brief,
                             idempotency_key, public_token_hash)
  values (v_client, 'catalogue', 'en_attente_paiement', 'MGA', p_locale, v_total, p_deposit_percent,
          coalesce(p_brief, '{}'::jsonb), p_idempotency_key, p_token_hash)
  returning id, number into v_order, v_number;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into s from public.services where code = it ->> 'code';
    v_lot := v_lot + 1;
    insert into public.order_items (order_id, service_id, qty, unit_price_cents, lot_no, delivery_days)
    values (v_order, s.id, coalesce((it ->> 'qty')::int, 1), s.price_mga * 100, v_lot, s.delivery_days);
  end loop;

  for v_kv in select key, value from jsonb_each(coalesce(p_brief, '{}'::jsonb)) loop
    insert into public.order_inputs (order_id, key, value) values (v_order, v_kv.key, v_kv.value);
  end loop;

  insert into public.contracts (order_id, client_id, status, terms_version, body_snapshot, deposit_percent)
  values (v_order, v_client, 'envoye', p_terms_version, p_body, p_deposit_percent)
  returning id into v_contract;

  insert into public.contract_lots (contract_id, lot_no, label, delivery_days)
  select v_contract, oi.lot_no, sv.name, oi.delivery_days
  from public.order_items oi join public.services sv on sv.id = oi.service_id
  where oi.order_id = v_order;

  v_invoice := public.sign_contract(v_contract, p_signer_name, p_ip_hash,
                                    'client:' || coalesce(p_client ->> 'email', '?'));
  return jsonb_build_object('created', true, 'order_id', v_order, 'number', v_number,
                            'contract_id', v_contract, 'invoice_id', v_invoice);
end $$;

-- ---------------------------------------------------------------------------
-- Facture de solde (une seule par contrat) et encaissement d'une facture
-- ---------------------------------------------------------------------------
create unique index invoices_one_balance_per_contract on public.invoices (contract_id)
  where kind = 'solde' and status <> 'annulee';

create function public.issue_balance_invoice(p_contract_id uuid, p_actor text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.contracts%rowtype;
  v_total bigint;
  v_currency text;
  v_label text;
  v_paid bigint;
  v_balance bigint;
  v_invoice uuid;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into c from public.contracts where id = p_contract_id for update;
  if not found then raise exception 'contrat introuvable' using errcode = 'P0002'; end if;
  if c.status <> 'signe' or c.deposit_received_at is null then
    raise exception 'solde impossible : contrat non signé ou acompte non reçu' using errcode = 'P0001';
  end if;
  select id into v_invoice from public.invoices
  where contract_id = c.id and kind = 'solde' and status <> 'annulee';
  if found then return v_invoice; end if;

  if c.quote_id is not null then
    select total_cents, currency, number into v_total, v_currency, v_label from public.quotes where id = c.quote_id;
  else
    select total_cents, currency, number into v_total, v_currency, v_label from public.orders where id = c.order_id;
  end if;
  select coalesce(sum(total_cents), 0) into v_paid from public.invoices
  where contract_id = c.id and kind = 'acompte' and status <> 'annulee';
  v_balance := v_total - v_paid;
  if v_balance <= 0 then
    raise exception 'aucun solde à facturer' using errcode = 'P0001';
  end if;

  insert into public.invoices (client_id, contract_id, order_id, kind, status, currency, total_cents, due_date)
  values (c.client_id, c.id, c.order_id, 'solde', 'emise', v_currency, v_balance,
          (now() at time zone 'Indian/Antananarivo')::date + 7)
  returning id into v_invoice;
  insert into public.invoice_lines (invoice_id, label, qty, unit_price_cents)
  values (v_invoice,
          jsonb_build_object('fr', 'Solde - ' || v_label, 'en', 'Balance - ' || v_label, 'mg', 'Sisa aloa - ' || v_label),
          1, v_balance);
  return v_invoice;
end $$;

create function public.mark_invoice_paid(p_invoice_id uuid, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare i public.invoices%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into i from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'facture introuvable' using errcode = 'P0002'; end if;
  if i.status = 'payee' then return; end if;
  if i.status <> 'emise' then
    raise exception 'facture non encaissable (statut %)', i.status using errcode = 'P0001';
  end if;
  update public.invoices set status = 'payee', paid_at = now() where id = i.id;
end $$;

revoke all on function public.sign_contract(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, int, bigint)
  from public, anon, authenticated;
revoke all on function public.issue_balance_invoice(uuid, text) from public, anon, authenticated;
revoke all on function public.mark_invoice_paid(uuid, text) from public, anon, authenticated;
revoke all on function public.contracts_set_hash() from public, anon, authenticated;
grant execute on function public.sign_contract(uuid, text, text, text) to service_role;
grant execute on function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, int, bigint)
  to service_role;
grant execute on function public.issue_balance_invoice(uuid, text) to service_role;
grant execute on function public.mark_invoice_paid(uuid, text) to service_role;

-- Fonctions de déclencheur : jamais appelables depuis l'API.
revoke all on function public.audit_status_change() from public, anon, authenticated;
revoke all on function public.quotes_guard() from public, anon, authenticated;
revoke all on function public.quote_items_guard() from public, anon, authenticated;
revoke all on function public.contracts_guard() from public, anon, authenticated;
revoke all on function public.invoices_guard() from public, anon, authenticated;
