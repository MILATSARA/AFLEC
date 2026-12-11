-- Prompt 2 : clients, devis, contrats, factures, commande directe
-- Montants : entiers en unité mineure (x100), y compris pour l'Ariary, jamais de flottants.
-- Règle des 5 jours : delivery_days entre 1 et 5 sur chaque ligne et chaque lot (contrainte en base).

-- ---------------------------------------------------------------------------
-- Réglages : commande en ligne désactivée tant que les CGV ne sont pas validées par un juriste
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value) values
  ('orderingEnabled', 'false'::jsonb),
  ('depositPercent', '50'::jsonb)
on conflict (key) do nothing;

-- Forfaits livrables en une seule fois : commandables (si orderingEnabled). Les forfaits par lots
-- (pack-meal, étude) passent par un devis qui découpe les lots ; l'abonnement arrive au Prompt 4.
update public.services set orderable = true where code in ('diagnostic', 'tableau-de-bord', 'site-impact');

-- ---------------------------------------------------------------------------
-- Profils et clients
-- ---------------------------------------------------------------------------
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'client' check (role in ('admin', 'client')),
  full_name text,
  organisation text,
  phone text,
  locale text not null default 'fr' check (locale in ('fr', 'en', 'mg')),
  country text,
  created_at timestamptz not null default now()
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users(id) on delete set null,
  name text not null,
  organisation text,
  email text not null,
  phone text,
  country text,
  tax_id text,
  address jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index clients_email_key on public.clients (lower(email));
create index clients_owner_idx on public.clients (owner_user_id);

-- Le client connecté ne voit que ses lignes.
create function public.owns_client(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clients where id = c and owner_user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Numérotation séquentielle sans trou : DEV-AAAA-0001, FAC-AAAA-0001, CMD-AAAA-0001
-- Le compteur est incrémenté dans la même transaction que le document : un échec annule les deux.
-- ---------------------------------------------------------------------------
create table public.doc_counters (
  kind text not null check (kind in ('quote', 'invoice', 'order')),
  year int not null,
  last_value int not null default 0,
  primary key (kind, year)
);
alter table public.doc_counters enable row level security; -- aucune politique : accès réservé au serveur

create function public.next_doc_number(p_kind text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year int := extract(year from (now() at time zone 'Indian/Antananarivo'))::int;
  v_prefix text;
  v_n int;
begin
  v_prefix := case p_kind when 'quote' then 'DEV' when 'invoice' then 'FAC' when 'order' then 'CMD' end;
  if v_prefix is null then
    raise exception 'type de document inconnu : %', p_kind using errcode = 'P0001';
  end if;
  -- Le verrou de ligne pris par ON CONFLICT sérialise les transactions concurrentes.
  insert into public.doc_counters (kind, year, last_value) values (p_kind, v_year, 1)
  on conflict (kind, year) do update set last_value = public.doc_counters.last_value + 1
  returning last_value into v_n;
  return v_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
end $$;
revoke all on function public.next_doc_number(text) from public, anon, authenticated;
grant execute on function public.next_doc_number(text) to service_role;

-- ---------------------------------------------------------------------------
-- Devis
-- ---------------------------------------------------------------------------
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('quote'),
  client_id uuid not null references public.clients(id),
  lead_id uuid references public.leads(id),
  status text not null default 'brouillon'
    check (status in ('brouillon', 'envoye', 'accepte', 'refuse', 'expire')),
  currency text not null default 'MGA' check (currency in ('MGA', 'EUR')),
  locale text not null default 'fr' check (locale in ('fr', 'en', 'mg')),
  valid_until date,
  notes jsonb not null default '{}'::jsonb,
  total_cents bigint not null default 0 check (total_cents >= 0),
  public_token_hash text unique,
  refusal_reason text,
  snapshot jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  accepted_at timestamptz,
  refused_at timestamptz
);
create index quotes_client_idx on public.quotes (client_id);
create index quotes_status_idx on public.quotes (status, valid_until);

create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  service_id uuid references public.services(id),
  label jsonb not null,
  qty numeric(10, 2) not null default 1 check (qty > 0),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  lot_no int not null default 1 check (lot_no >= 1),
  -- Règle centrale : jamais plus de 5 jours par ligne ou par lot.
  delivery_days int not null default 5 check (delivery_days between 1 and 5),
  position int not null default 0
);
create index quote_items_quote_idx on public.quote_items (quote_id, position);

-- ---------------------------------------------------------------------------
-- Commandes (boutique)
-- ---------------------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('order'),
  client_id uuid not null references public.clients(id),
  source text not null default 'catalogue' check (source in ('catalogue', 'devis')),
  status text not null default 'en_attente_paiement'
    check (status in ('panier', 'en_attente_paiement', 'paye', 'en_cours', 'livre', 'annule')),
  currency text not null default 'MGA' check (currency in ('MGA', 'EUR')),
  locale text not null default 'fr' check (locale in ('fr', 'en', 'mg')),
  total_cents bigint not null default 0 check (total_cents >= 0),
  deposit_percent int not null default 50 check (deposit_percent between 0 and 100),
  brief jsonb not null default '{}'::jsonb,
  quote_id uuid references public.quotes(id),
  idempotency_key text unique,
  public_token_hash text unique,
  created_at timestamptz not null default now()
);
create index orders_client_idx on public.orders (client_id);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  service_id uuid not null references public.services(id),
  qty int not null default 1 check (qty >= 1),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  lot_no int not null default 1 check (lot_no >= 1),
  delivery_days int not null check (delivery_days between 1 and 5)
);
create index order_items_order_idx on public.order_items (order_id);

create table public.order_inputs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  key text not null,
  value jsonb not null default 'null'::jsonb,
  file_path text,
  unique (order_id, key)
);

-- Paniers : par session (cookie) ; rattachés à un compte quand il existera (espace client).
create table public.carts (
  id uuid primary key default gen_random_uuid(),
  session_hash text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index carts_ip_idx on public.carts (ip_hash, created_at desc);

create table public.cart_items (
  cart_id uuid not null references public.carts(id) on delete cascade,
  service_id uuid not null references public.services(id),
  qty int not null default 1 check (qty between 1 and 10),
  primary key (cart_id, service_id)
);

-- ---------------------------------------------------------------------------
-- Contrats, échéances par lot, factures
-- ---------------------------------------------------------------------------
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid unique references public.quotes(id),
  order_id uuid unique references public.orders(id),
  client_id uuid not null references public.clients(id),
  status text not null default 'brouillon' check (status in ('brouillon', 'envoye', 'signe', 'annule')),
  terms_version text not null,
  body_snapshot jsonb not null,
  signed_at timestamptz,
  signer_name text,
  signer_ip_hash text,
  signature_hash text,
  deposit_percent int not null default 50 check (deposit_percent between 0 and 100),
  deposit_received_at timestamptz,
  clock_start_at timestamptz,
  created_at timestamptz not null default now(),
  check (quote_id is not null or order_id is not null)
);
create index contracts_client_idx on public.contracts (client_id);

-- Un lot = une échéance de livraison, toujours <= 5 jours.
create table public.contract_lots (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts(id) on delete cascade,
  lot_no int not null check (lot_no >= 1),
  label jsonb not null,
  delivery_days int not null check (delivery_days between 1 and 5),
  due_at timestamptz,
  delivered_at timestamptz,
  unique (contract_id, lot_no)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('invoice'),
  client_id uuid not null references public.clients(id),
  contract_id uuid references public.contracts(id),
  order_id uuid references public.orders(id),
  kind text not null check (kind in ('acompte', 'solde', 'abonnement', 'boutique')),
  status text not null default 'emise' check (status in ('brouillon', 'emise', 'payee', 'annulee')),
  currency text not null default 'MGA' check (currency in ('MGA', 'EUR')),
  total_cents bigint not null check (total_cents >= 0),
  due_date date,
  issued_at timestamptz not null default now(),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index invoices_client_idx on public.invoices (client_id);
create index invoices_contract_idx on public.invoices (contract_id);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  label jsonb not null,
  qty numeric(10, 2) not null default 1 check (qty > 0),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  position int not null default 0
);

-- Documents PDF (devis, contrat, facture) stockés dans le bucket privé « documents ».
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('devis', 'contrat', 'facture')),
  entity_id uuid not null,
  client_id uuid references public.clients(id),
  path text not null unique,
  created_at timestamptz not null default now(),
  unique (kind, entity_id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  entity text not null,
  entity_id uuid not null,
  meta jsonb not null default '{}'::jsonb
);
create index audit_entity_idx on public.audit_log (entity, entity_id, at);

-- ---------------------------------------------------------------------------
-- Journal d'audit : alimenté par la base à chaque changement de statut
-- ---------------------------------------------------------------------------
create function public.audit_status_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.audit_log (actor, action, entity, entity_id, meta)
    values (
      coalesce(auth.uid()::text, nullif(current_setting('app.actor', true), ''), 'system'),
      case when tg_op = 'INSERT' then 'create' else 'status' end,
      tg_table_name,
      new.id,
      jsonb_build_object('from', case when tg_op = 'INSERT' then null else old.status end, 'to', new.status)
    );
  end if;
  return new;
end $$;

create trigger quotes_audit after insert or update of status on public.quotes
  for each row execute function public.audit_status_change();
create trigger contracts_audit after insert or update of status on public.contracts
  for each row execute function public.audit_status_change();
create trigger invoices_audit after insert or update of status on public.invoices
  for each row execute function public.audit_status_change();
create trigger orders_audit after insert or update of status on public.orders
  for each row execute function public.audit_status_change();

-- ---------------------------------------------------------------------------
-- Gardes : un devis accepté est figé, un contrat signé aussi, une facture émise ne change plus de montant
-- ---------------------------------------------------------------------------
create function public.quotes_guard()
returns trigger language plpgsql as $$
begin
  if old.status in ('accepte', 'refuse', 'expire') and (
       new.status is distinct from old.status
    or new.total_cents is distinct from old.total_cents
    or new.client_id is distinct from old.client_id
    or new.currency is distinct from old.currency
  ) then
    raise exception 'devis % figé (statut %)', old.number, old.status using errcode = 'P0001';
  end if;
  if old.snapshot is not null and new.snapshot is distinct from old.snapshot then
    raise exception 'le snapshot du devis % est immuable', old.number using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger quotes_guard_trg before update on public.quotes
  for each row execute function public.quotes_guard();

-- Les lignes ne se modifient que tant que le devis est un brouillon.
create function public.quote_items_guard()
returns trigger language plpgsql as $$
declare v_status text;
begin
  select status into v_status from public.quotes where id = coalesce(new.quote_id, old.quote_id);
  if v_status is distinct from 'brouillon' then
    raise exception 'devis figé (statut %) : lignes non modifiables', v_status using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger quote_items_guard_trg before insert or update or delete on public.quote_items
  for each row execute function public.quote_items_guard();

create function public.contracts_guard()
returns trigger language plpgsql as $$
begin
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
create trigger contracts_guard_trg before update on public.contracts
  for each row execute function public.contracts_guard();

create function public.invoices_guard()
returns trigger language plpgsql as $$
begin
  if old.status <> 'brouillon' and (
       new.total_cents is distinct from old.total_cents
    or new.currency is distinct from old.currency
    or new.number is distinct from old.number
  ) then
    raise exception 'facture % émise : montant immuable', old.number using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoices_guard_trg before update on public.invoices
  for each row execute function public.invoices_guard();

-- ---------------------------------------------------------------------------
-- Opérations atomiques, exécutables par le serveur seulement (service_role)
-- ---------------------------------------------------------------------------

-- Devis expirés : passés au statut « expire » (appelé avant chaque lecture côté serveur).
create function public.expire_quotes()
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.quotes set status = 'expire'
  where status = 'envoye' and valid_until is not null
    and valid_until < (now() at time zone 'Indian/Antananarivo')::date;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Acceptation d'un devis : fige un snapshot, crée le contrat à signer et ses lots. Idempotent.
create function public.accept_quote(
  p_quote_id uuid, p_terms_version text, p_body jsonb, p_deposit_percent int, p_actor text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  q public.quotes%rowtype;
  v_contract uuid;
  v_total bigint;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into q from public.quotes where id = p_quote_id for update;
  if not found then raise exception 'devis introuvable' using errcode = 'P0002'; end if;

  select id into v_contract from public.contracts where quote_id = q.id;
  if q.status = 'accepte' then return v_contract; end if;
  if q.status <> 'envoye' then
    raise exception 'devis non acceptable (statut %)', q.status using errcode = 'P0001';
  end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'Indian/Antananarivo')::date then
    raise exception 'devis expiré' using errcode = 'P0001';
  end if;

  select coalesce(sum(round(qty * unit_price_cents)), 0)::bigint into v_total
  from public.quote_items where quote_id = q.id;
  if v_total <> q.total_cents then
    raise exception 'total du devis incohérent' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.quote_items where quote_id = q.id) then
    raise exception 'devis sans ligne' using errcode = 'P0001';
  end if;

  update public.quotes set
    status = 'accepte',
    accepted_at = now(),
    snapshot = jsonb_build_object(
      'quote', to_jsonb(q) - 'snapshot' - 'public_token_hash',
      'client', (select to_jsonb(c) from public.clients c where c.id = q.client_id),
      'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.position, i.id), '[]'::jsonb)
                from public.quote_items i where i.quote_id = q.id)
    )
  where id = q.id;

  insert into public.contracts (quote_id, client_id, status, terms_version, body_snapshot, deposit_percent)
  values (q.id, q.client_id, 'envoye', p_terms_version, p_body, p_deposit_percent)
  returning id into v_contract;

  insert into public.contract_lots (contract_id, lot_no, label, delivery_days)
  select v_contract, i.lot_no, (array_agg(i.label order by i.position))[1], max(i.delivery_days)
  from public.quote_items i where i.quote_id = q.id
  group by i.lot_no;

  return v_contract;
end $$;

-- Démarre l'horloge du premier lot non livré (jours calendaires, <= 5 par lot).
create function public.start_first_lot_clock(p_contract_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_start timestamptz;
begin
  select clock_start_at into v_start from public.contracts where id = p_contract_id;
  if v_start is null then return; end if;
  update public.contract_lots set due_at = v_start + (delivery_days || ' days')::interval
  where id = (
    select id from public.contract_lots
    where contract_id = p_contract_id and delivered_at is null and due_at is null
    order by lot_no limit 1
  ) and not exists (
    select 1 from public.contract_lots where contract_id = p_contract_id and due_at is not null and delivered_at is null
  );
end $$;

-- Signature électronique simple : fige le contrat, émet la facture d'acompte. Idempotent.
create function public.sign_contract(
  p_contract_id uuid, p_signer_name text, p_ip_hash text, p_signature_hash text, p_actor text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.contracts%rowtype;
  v_total bigint;
  v_currency text;
  v_lead uuid;
  v_label text;
  v_deposit bigint;
  v_invoice uuid;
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
  if length(trim(coalesce(p_signer_name, ''))) < 2 then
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
    status = 'signe', signed_at = now(), signer_name = trim(p_signer_name),
    signer_ip_hash = p_ip_hash, signature_hash = p_signature_hash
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
    update public.contracts set clock_start_at = signed_at where id = c.id;
    perform public.start_first_lot_clock(c.id);
  end if;

  if v_lead is not null then
    update public.leads set status = 'gagne' where id = v_lead;
  end if;
  return v_invoice;
end $$;

-- L'administrateur confirme l'acompte : l'horloge des 5 jours démarre (max(signature, acompte)).
create function public.mark_deposit_received(p_contract_id uuid, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.contracts%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into c from public.contracts where id = p_contract_id for update;
  if not found then raise exception 'contrat introuvable' using errcode = 'P0002'; end if;
  if c.status <> 'signe' then
    raise exception 'acompte impossible : contrat non signé' using errcode = 'P0001';
  end if;
  if c.deposit_received_at is not null then return; end if;

  update public.contracts set
    deposit_received_at = now(),
    clock_start_at = greatest(signed_at, now())
  where id = c.id;
  update public.invoices set status = 'payee', paid_at = now()
  where contract_id = c.id and kind = 'acompte' and status = 'emise';
  if c.order_id is not null then
    update public.orders set status = 'en_cours' where id = c.order_id and status = 'en_attente_paiement';
  end if;
  perform public.start_first_lot_clock(c.id);
end $$;

-- Lot livré : le lot suivant démarre à la livraison validée, jamais au-delà de 5 jours.
create function public.mark_lot_delivered(p_lot_id uuid, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.contract_lots%rowtype;
  v_next uuid;
  v_order uuid;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into l from public.contract_lots where id = p_lot_id for update;
  if not found then raise exception 'lot introuvable' using errcode = 'P0002'; end if;
  if l.due_at is null then
    raise exception 'lot non démarré : acompte non confirmé' using errcode = 'P0001';
  end if;
  if l.delivered_at is not null then return; end if;

  update public.contract_lots set delivered_at = now() where id = l.id;
  select id into v_next from public.contract_lots
  where contract_id = l.contract_id and delivered_at is null and id <> l.id
  order by lot_no limit 1;
  if v_next is not null then
    update public.contract_lots set due_at = now() + (delivery_days || ' days')::interval where id = v_next;
  else
    select order_id into v_order from public.contracts where id = l.contract_id;
    if v_order is not null then
      update public.orders set status = 'livre' where id = v_order and status = 'en_cours';
    end if;
  end if;
end $$;

-- Commande directe : client, commande, contrat signé (snapshot), facture d'acompte et audit en UNE transaction.
-- Les prix et délais viennent TOUJOURS de la table services, jamais du navigateur. Idempotent.
create function public.create_order(
  p_client jsonb, p_items jsonb, p_brief jsonb, p_locale text, p_idempotency_key text,
  p_token_hash text, p_terms_version text, p_body jsonb, p_signer_name text,
  p_ip_hash text, p_signature_hash text, p_deposit_percent int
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

  -- Client : retrouvé par e-mail (insensible à la casse), sinon créé.
  select id into v_client from public.clients where lower(email) = lower(p_client ->> 'email');
  if v_client is null then
    insert into public.clients (name, organisation, email, phone, country)
    values (p_client ->> 'name', nullif(p_client ->> 'organisation', ''), p_client ->> 'email',
            nullif(p_client ->> 'phone', ''), nullif(p_client ->> 'country', ''))
    returning id into v_client;
  end if;

  insert into public.orders (client_id, source, status, currency, locale, deposit_percent, brief,
                             idempotency_key, public_token_hash)
  values (v_client, 'catalogue', 'en_attente_paiement', 'MGA', p_locale, p_deposit_percent,
          coalesce(p_brief, '{}'::jsonb), p_idempotency_key, p_token_hash)
  returning id, number into v_order, v_number;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into s from public.services where code = it ->> 'code' and active and orderable;
    if not found or s.price_mga is null then
      raise exception 'forfait non commandable : %', it ->> 'code' using errcode = 'P0001';
    end if;
    v_qty := coalesce((it ->> 'qty')::int, 1);
    if v_qty < 1 or v_qty > 10 then
      raise exception 'quantité invalide' using errcode = 'P0001';
    end if;
    v_lot := v_lot + 1;
    insert into public.order_items (order_id, service_id, qty, unit_price_cents, lot_no, delivery_days)
    values (v_order, s.id, v_qty, s.price_mga * 100, v_lot, s.delivery_days);
    v_total := v_total + s.price_mga * 100 * v_qty;
  end loop;
  update public.orders set total_cents = v_total where id = v_order;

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

  v_invoice := public.sign_contract(v_contract, p_signer_name, p_ip_hash, p_signature_hash,
                                    'client:' || coalesce(p_client ->> 'email', '?'));
  return jsonb_build_object('created', true, 'order_id', v_order, 'number', v_number,
                            'contract_id', v_contract, 'invoice_id', v_invoice);
end $$;

-- Seul le serveur (service_role) exécute ces fonctions.
revoke all on function public.expire_quotes() from public, anon, authenticated;
revoke all on function public.accept_quote(uuid, text, jsonb, int, text) from public, anon, authenticated;
revoke all on function public.start_first_lot_clock(uuid) from public, anon, authenticated;
revoke all on function public.sign_contract(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.mark_deposit_received(uuid, text) from public, anon, authenticated;
revoke all on function public.mark_lot_delivered(uuid, text) from public, anon, authenticated;
revoke all on function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, text, int)
  from public, anon, authenticated;
grant execute on function public.expire_quotes() to service_role;
grant execute on function public.accept_quote(uuid, text, jsonb, int, text) to service_role;
grant execute on function public.start_first_lot_clock(uuid) to service_role;
grant execute on function public.sign_contract(uuid, text, text, text, text) to service_role;
grant execute on function public.mark_deposit_received(uuid, text) to service_role;
grant execute on function public.mark_lot_delivered(uuid, text) to service_role;
grant execute on function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, text, int)
  to service_role;

-- ---------------------------------------------------------------------------
-- RLS : un client ne voit que ses lignes ; un admin voit tout ; aucune écriture publique
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_inputs enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.contracts enable row level security;
alter table public.contract_lots enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.documents enable row level security;
alter table public.audit_log enable row level security;

create policy "profiles_own_select" on public.profiles for select to authenticated using (user_id = auth.uid());
create policy "profiles_admin_all" on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "clients_own_select" on public.clients for select to authenticated
  using (owner_user_id = auth.uid());
create policy "clients_admin_all" on public.clients for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "quotes_own_select" on public.quotes for select to authenticated
  using (public.owns_client(client_id));
create policy "quotes_admin_all" on public.quotes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "quote_items_own_select" on public.quote_items for select to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_id and public.owns_client(q.client_id)));
create policy "quote_items_admin_all" on public.quote_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "orders_own_select" on public.orders for select to authenticated
  using (public.owns_client(client_id));
create policy "orders_admin_all" on public.orders for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "order_items_own_select" on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and public.owns_client(o.client_id)));
create policy "order_items_admin_all" on public.order_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "order_inputs_own_select" on public.order_inputs for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and public.owns_client(o.client_id)));
create policy "order_inputs_admin_all" on public.order_inputs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "carts_own_select" on public.carts for select to authenticated using (user_id = auth.uid());
create policy "carts_admin_select" on public.carts for select to authenticated using (public.is_admin());
create policy "cart_items_own_select" on public.cart_items for select to authenticated
  using (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid()));
create policy "cart_items_admin_select" on public.cart_items for select to authenticated using (public.is_admin());

create policy "contracts_own_select" on public.contracts for select to authenticated
  using (public.owns_client(client_id));
create policy "contracts_admin_all" on public.contracts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "contract_lots_own_select" on public.contract_lots for select to authenticated
  using (exists (select 1 from public.contracts c where c.id = contract_id and public.owns_client(c.client_id)));
create policy "contract_lots_admin_all" on public.contract_lots for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "invoices_own_select" on public.invoices for select to authenticated
  using (public.owns_client(client_id));
create policy "invoices_admin_all" on public.invoices for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "invoice_lines_own_select" on public.invoice_lines for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id and public.owns_client(i.client_id)));
create policy "invoice_lines_admin_all" on public.invoice_lines for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "documents_own_select" on public.documents for select to authenticated
  using (client_id is not null and public.owns_client(client_id));
create policy "documents_admin_all" on public.documents for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "audit_log_admin_select" on public.audit_log for select to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Stockage privé des PDF : aucun accès direct ; le serveur délivre des URL signées courtes
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
on conflict (id) do nothing;
