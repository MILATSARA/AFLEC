-- Prompt 2 (suite) : le contrat d'une commande directe porte le numéro CMD attribué par la base.
-- Le gabarit envoie le marqueur __ORDER_NUMBER__ ; create_order le remplace avant de figer le contrat.

create or replace function public.create_order(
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
  v_body jsonb;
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

  -- Le contrat porte le numéro de commande, attribué dans cette transaction (donc sans trou).
  v_body := replace(p_body::text, '__ORDER_NUMBER__', v_number)::jsonb;
  insert into public.contracts (order_id, client_id, status, terms_version, body_snapshot, deposit_percent)
  values (v_order, v_client, 'envoye', p_terms_version, v_body, p_deposit_percent)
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
