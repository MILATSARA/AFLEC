-- Prompt 5 : boutique unifiée (forfaits de services + produits numériques + aimants à prospects).
--
-- Principes :
--  * on ne duplique pas `orders` : une commande peut porter des lignes de forfait (service_id) et/ou de produit
--    numérique (product_id) ; un forfait garde son contrat, son acompte et son horloge de 5 jours, un produit est
--    livré dès que le paiement est confirmé ;
--  * un panier mixte donne UNE facture : acompte du forfait + produits numériques en totalité ;
--  * les fichiers vivent dans un bucket PRIVÉ (`products`) : jamais d'URL publique, seulement des URL signées de
--    60 secondes délivrées par `consume_download`, qui compte, expire et plafonne les téléchargements ;
--  * la vue `catalog_items` unifie forfaits, produits et formules d'abonnement pour l'affichage.

-- ---------------------------------------------------------------------------
-- Produits numériques
-- ---------------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  kind text not null check (kind in ('payant', 'gratuit')),
  title jsonb not null,
  description jsonb not null default '{}'::jsonb,
  -- secteurs concernés ; vide = tous les secteurs (aucune affectation inventée)
  sectors text[] not null default '{}'
    check (sectors <@ array['agriculture', 'peche', 'elevage', 'environnement', 'autre']::text[]),
  price_mga bigint,
  price_eur_cents bigint,
  -- [{ "path": "...", "name": "...", "size": 123 }] : chemins dans le bucket privé `products`
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  cover_path text,
  languages text[] not null default array['fr']::text[]
    check (languages <@ array['fr', 'en', 'mg']::text[] and cardinality(languages) >= 1),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'payant' and price_mga is not null and price_mga >= 1) or (kind = 'gratuit' and price_mga is null)),
  check (price_eur_cents is null or (kind = 'payant' and price_eur_cents >= 0)),
  -- un produit ne peut être mis en vente sans fichier à livrer
  check (not active or jsonb_array_length(files) >= 1)
);
create index products_active_idx on public.products (active, kind);

-- Les forfaits peuvent être filtrés par secteur ; vide = tous les secteurs.
alter table public.services add column sectors text[] not null default '{}'
  check (sectors <@ array['agriculture', 'peche', 'elevage', 'environnement', 'autre']::text[]);

-- ---------------------------------------------------------------------------
-- Commandes : lignes de produit, acceptation des conditions de vente
-- ---------------------------------------------------------------------------
alter table public.order_items alter column service_id drop not null;
alter table public.order_items alter column delivery_days drop not null;
alter table public.order_items add column product_id uuid references public.products(id);
alter table public.order_items add constraint order_items_one_target
  check ((service_id is not null) <> (product_id is not null));
alter table public.order_items add constraint order_items_service_has_delay
  check (service_id is null or delivery_days is not null);
create unique index order_items_product_once on public.order_items (order_id, product_id) where product_id is not null;

-- Conditions de vente acceptées (version, nom, horodatage, empreinte d'IP) : pour une commande de produits
-- seuls il n'y a pas de contrat, l'acceptation vit donc sur la commande elle-même.
alter table public.orders
  add column terms_version text,
  add column accepted_at timestamptz,
  add column signer_name text,
  add column accepted_ip_hash text;

-- Panier : les produits numériques sont toujours en un exemplaire.
create table public.cart_products (
  cart_id uuid not null references public.carts(id) on delete cascade,
  product_id uuid not null references public.products(id),
  primary key (cart_id, product_id)
);

-- ---------------------------------------------------------------------------
-- Inscriptions aux ressources gratuites (double consentement, comme la newsletter)
-- ---------------------------------------------------------------------------
create table public.lead_magnet_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and length(email) <= 254),
  product_id uuid not null references public.products(id),
  locale text not null default 'fr' check (locale in ('fr', 'en', 'mg')),
  consent boolean not null check (consent),
  consent_at timestamptz not null default now(),
  token_hash text,
  token_sent_at timestamptz,
  confirmed_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now(),
  unique (email, product_id)
);
create index lead_magnet_signups_ip_idx on public.lead_magnet_signups (ip_hash, created_at desc);
create index lead_magnet_signups_token_idx on public.lead_magnet_signups (token_hash) where token_hash is not null;

-- ---------------------------------------------------------------------------
-- Droits de téléchargement : comptés, limités dans le temps, un par (commande, produit) ou par inscription
-- ---------------------------------------------------------------------------
create table public.download_grants (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  signup_id uuid references public.lead_magnet_signups(id) on delete cascade,
  product_id uuid not null references public.products(id),
  token_hash text not null,
  expires_at timestamptz not null,
  max_downloads int not null default 5 check (max_downloads between 1 and 200),
  used int not null default 0 check (used >= 0),
  renewals int not null default 0 check (renewals between 0 and 10),
  last_download_at timestamptz,
  created_at timestamptz not null default now(),
  check ((order_id is not null) <> (signup_id is not null))
);
create unique index download_grants_order_product on public.download_grants (order_id, product_id) where order_id is not null;
create unique index download_grants_signup on public.download_grants (signup_id) where signup_id is not null;

-- ---------------------------------------------------------------------------
-- Vue unifiée du catalogue (forfaits, produits numériques, formules d'abonnement)
-- Lue avec les droits de l'appelant : les politiques de chaque table s'appliquent (seuls les actifs sont publics).
-- ---------------------------------------------------------------------------
create view public.catalog_items with (security_invoker = true) as
  select 'forfait'::text as item_type, s.code as slug, s.name as title, s.description, s.price_mga, s.price_eur_cents,
         s.delivery_days, null::text as kind, s.sectors, '{}'::text[] as languages, s.orderable as orderable, s.active
  from public.services s
  where s.code <> 'abonnement'
  union all
  select 'produit', p.slug, p.title, p.description, p.price_mga, p.price_eur_cents,
         null::int, p.kind, p.sectors, p.languages, (p.kind = 'payant'), p.active
  from public.products p
  union all
  select 'abonnement', pl.code, pl.name, pl.description, pl.price_mga, pl.price_eur_cents,
         null::int, null::text, '{}'::text[], '{}'::text[], false, pl.active
  from public.plans pl;
grant select on public.catalog_items to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Commande de produits numériques seuls : pas de contrat, pas d'acompte, une facture « boutique » réglée en totalité
-- ---------------------------------------------------------------------------
create function public.create_product_order(
  p_client jsonb, p_products jsonb, p_locale text, p_idempotency_key text, p_token_hash text,
  p_terms_version text, p_signer_name text, p_ip_hash text, p_expected_total_cents bigint
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_existing public.orders%rowtype;
  v_client uuid;
  v_order uuid;
  v_number text;
  v_invoice uuid;
  v_total bigint := 0;
  v_name text := trim(coalesce(p_signer_name, ''));
  it jsonb;
  pr public.products%rowtype;
  v_seen text[] := '{}';
begin
  perform set_config('app.actor', 'client:' || coalesce(p_client ->> 'email', '?'), true);

  if p_idempotency_key is null or length(p_idempotency_key) < 16 then
    raise exception 'clé d''idempotence requise' using errcode = 'P0001';
  end if;
  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    select id into v_invoice from public.invoices where order_id = v_existing.id and kind = 'boutique' order by created_at limit 1;
    return jsonb_build_object('created', false, 'order_id', v_existing.id, 'number', v_existing.number, 'invoice_id', v_invoice);
  end if;

  if jsonb_typeof(p_products) <> 'array' or jsonb_array_length(p_products) = 0 then
    raise exception 'panier vide' using errcode = 'P0001';
  end if;
  if length(v_name) < 2 then raise exception 'nom du signataire requis' using errcode = 'P0001'; end if;
  if coalesce(p_client ->> 'email', '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'adresse e-mail invalide' using errcode = 'P0001';
  end if;

  for it in select * from jsonb_array_elements(p_products) loop
    if (it ->> 'slug') = any (v_seen) then raise exception 'produit en double' using errcode = 'P0001'; end if;
    v_seen := v_seen || (it ->> 'slug');
    select * into pr from public.products where slug = it ->> 'slug' and active and kind = 'payant';
    if not found then raise exception 'produit non commandable : %', it ->> 'slug' using errcode = 'P0001'; end if;
    v_total := v_total + pr.price_mga * 100;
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
                             idempotency_key, public_token_hash, terms_version, accepted_at, signer_name, accepted_ip_hash)
  values (v_client, 'catalogue', 'en_attente_paiement', 'MGA', p_locale, v_total, 0, '{}'::jsonb,
          p_idempotency_key, p_token_hash, p_terms_version, now(), v_name, p_ip_hash)
  returning id, number into v_order, v_number;

  insert into public.order_items (order_id, product_id, qty, unit_price_cents, lot_no, delivery_days)
  select v_order, pr2.id, 1, pr2.price_mga * 100, 1, null
  from jsonb_array_elements(p_products) e join public.products pr2 on pr2.slug = e ->> 'slug';

  insert into public.invoices (client_id, order_id, kind, status, currency, total_cents, due_date)
  values (v_client, v_order, 'boutique', 'emise', 'MGA', v_total, (now() at time zone 'Indian/Antananarivo')::date)
  returning id into v_invoice;
  insert into public.invoice_lines (invoice_id, label, qty, unit_price_cents, position)
  select v_invoice, pr2.title, 1, pr2.price_mga * 100, row_number() over (order by pr2.slug)
  from jsonb_array_elements(p_products) e join public.products pr2 on pr2.slug = e ->> 'slug';

  return jsonb_build_object('created', true, 'order_id', v_order, 'number', v_number, 'invoice_id', v_invoice);
end $$;

-- ---------------------------------------------------------------------------
-- Signature : l'acompte ne porte que sur les forfaits ; les produits numériques sont facturés en totalité
-- sur la MÊME facture (une seule facture par commande, chaque ligne suit sa propre livraison).
-- ---------------------------------------------------------------------------
create or replace function public.sign_contract(
  p_contract_id uuid, p_signer_name text, p_ip_hash text, p_actor text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.contracts%rowtype;
  v_total bigint;
  v_products bigint := 0;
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
    select id into v_invoice from public.invoices where contract_id = c.id and kind in ('acompte', 'boutique')
    order by created_at limit 1;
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
    select currency, null::uuid, number into v_currency, v_lead, v_label from public.orders where id = c.order_id;
    select coalesce(sum(unit_price_cents * qty), 0) into v_total from public.order_items
    where order_id = c.order_id and service_id is not null;
    select coalesce(sum(unit_price_cents * qty), 0) into v_products from public.order_items
    where order_id = c.order_id and product_id is not null;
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
  if v_deposit + v_products > 0 then
    insert into public.invoices (client_id, contract_id, order_id, kind, status, currency, total_cents, due_date)
    values (c.client_id, c.id, c.order_id, case when v_deposit > 0 then 'acompte' else 'boutique' end, 'emise',
            v_currency, v_deposit + v_products, (now() at time zone 'Indian/Antananarivo')::date)
    returning id into v_invoice;
    if v_deposit > 0 then
      insert into public.invoice_lines (invoice_id, label, qty, unit_price_cents, position)
      values (v_invoice,
              jsonb_build_object('fr', 'Acompte ' || c.deposit_percent || ' % - ' || v_label,
                                 'en', 'Deposit ' || c.deposit_percent || '% - ' || v_label,
                                 'mg', 'Tombon-trosa aloha ' || c.deposit_percent || ' % - ' || v_label),
              1, v_deposit, 0);
    end if;
    if v_products > 0 then
      insert into public.invoice_lines (invoice_id, label, qty, unit_price_cents, position)
      select v_invoice, p.title, oi.qty, oi.unit_price_cents, 10 + row_number() over (order by p.slug)
      from public.order_items oi join public.products p on p.id = oi.product_id
      where oi.order_id = c.order_id and oi.product_id is not null;
    end if;
  end if;
  if v_deposit = 0 then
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
-- Commande de forfaits (avec ou sans produits numériques). Même fonction, un paramètre en plus.
-- ---------------------------------------------------------------------------
drop function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, int, bigint);

create function public.create_order(
  p_client jsonb, p_items jsonb, p_brief jsonb, p_locale text, p_idempotency_key text,
  p_token_hash text, p_terms_version text, p_body jsonb, p_signer_name text,
  p_ip_hash text, p_deposit_percent int, p_expected_total_cents bigint,
  p_products jsonb default '[]'::jsonb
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
  pr public.products%rowtype;
  v_qty int;
  v_kv record;
  v_body jsonb;
  v_seen text[] := '{}';
begin
  perform set_config('app.actor', 'client:' || coalesce(p_client ->> 'email', '?'), true);

  if p_idempotency_key is null or length(p_idempotency_key) < 16 then
    raise exception 'clé d''idempotence requise' using errcode = 'P0001';
  end if;
  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    select id into v_contract from public.contracts where order_id = v_existing.id;
    select id into v_invoice from public.invoices where order_id = v_existing.id and kind in ('acompte', 'boutique')
    order by created_at limit 1;
    return jsonb_build_object('created', false, 'order_id', v_existing.id, 'number', v_existing.number,
                              'contract_id', v_contract, 'invoice_id', v_invoice);
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'panier vide' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(p_products, '[]'::jsonb)) <> 'array' then
    raise exception 'produits invalides' using errcode = 'P0001';
  end if;
  if p_deposit_percent not between 0 and 100 then
    raise exception 'pourcentage d''acompte invalide' using errcode = 'P0001';
  end if;

  -- Total recalculé à partir des tables services et products, avant toute écriture.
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
  for it in select * from jsonb_array_elements(coalesce(p_products, '[]'::jsonb)) loop
    if (it ->> 'slug') = any (v_seen) then raise exception 'produit en double' using errcode = 'P0001'; end if;
    v_seen := v_seen || (it ->> 'slug');
    select * into pr from public.products where slug = it ->> 'slug' and active and kind = 'payant';
    if not found then raise exception 'produit non commandable : %', it ->> 'slug' using errcode = 'P0001'; end if;
    v_total := v_total + pr.price_mga * 100;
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
                             idempotency_key, public_token_hash, terms_version, accepted_at, signer_name, accepted_ip_hash)
  values (v_client, 'catalogue', 'en_attente_paiement', 'MGA', p_locale, v_total, p_deposit_percent,
          coalesce(p_brief, '{}'::jsonb), p_idempotency_key, p_token_hash, p_terms_version, now(),
          trim(coalesce(p_signer_name, '')), p_ip_hash)
  returning id, number into v_order, v_number;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into s from public.services where code = it ->> 'code';
    v_lot := v_lot + 1;
    insert into public.order_items (order_id, service_id, qty, unit_price_cents, lot_no, delivery_days)
    values (v_order, s.id, coalesce((it ->> 'qty')::int, 1), s.price_mga * 100, v_lot, s.delivery_days);
  end loop;
  insert into public.order_items (order_id, product_id, qty, unit_price_cents, lot_no, delivery_days)
  select v_order, p2.id, 1, p2.price_mga * 100, 1, null
  from jsonb_array_elements(coalesce(p_products, '[]'::jsonb)) e join public.products p2 on p2.slug = e ->> 'slug';

  for v_kv in select key, value from jsonb_each(coalesce(p_brief, '{}'::jsonb)) loop
    insert into public.order_inputs (order_id, key, value) values (v_order, v_kv.key, v_kv.value);
  end loop;

  -- Le contrat (forfaits seulement) porte le numéro de commande, attribué dans cette transaction (donc sans trou).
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

-- ---------------------------------------------------------------------------
-- Facture de solde : calculée sur les forfaits seulement (les produits sont déjà réglés dans la première facture)
-- ---------------------------------------------------------------------------
create or replace function public.issue_balance_invoice(p_contract_id uuid, p_actor text)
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
    select coalesce(sum(total_cents), 0) into v_paid from public.invoices
    where contract_id = c.id and kind = 'acompte' and status <> 'annulee';
  else
    select currency, number into v_currency, v_label from public.orders where id = c.order_id;
    select coalesce(sum(unit_price_cents * qty), 0) into v_total from public.order_items
    where order_id = c.order_id and service_id is not null;
    -- Même formule que sign_contract : seule la part « forfaits » de la première facture est un acompte.
    v_paid := round(v_total * c.deposit_percent / 100.0)::bigint;
  end if;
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

-- ---------------------------------------------------------------------------
-- Encaissement : une facture « boutique » soldée passe la commande à « payée » (les droits de téléchargement
-- sont délivrés ensuite par le serveur, de façon idempotente) ; l'abonnement garde son comportement.
-- ---------------------------------------------------------------------------
create or replace function public.mark_invoice_paid(p_invoice_id uuid, p_actor text)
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
  if i.kind = 'abonnement' then
    perform public.apply_subscription_payment(i.id, p_actor, now());
  elsif i.kind = 'boutique' and i.order_id is not null then
    update public.orders
    set status = case when exists (select 1 from public.contracts where order_id = i.order_id) then 'en_cours' else 'paye' end
    where id = i.order_id and status = 'en_attente_paiement';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Téléchargement : une seule porte d'entrée, qui vérifie, compte et plafonne.
-- Appelée par le serveur après avoir établi QUI demande (lien personnel signé ou session du client).
-- ---------------------------------------------------------------------------
create function public.consume_download(p_grant_id uuid, p_token_hash text, p_file_index int default 0,
                                        p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  g public.download_grants%rowtype;
  pr public.products%rowtype;
  v_file jsonb;
begin
  select * into g from public.download_grants where id = p_grant_id for update;
  if not found then raise exception 'lien invalide' using errcode = 'P0001'; end if;
  if p_token_hash is not null and g.token_hash <> p_token_hash then
    raise exception 'lien invalide' using errcode = 'P0001';
  end if;
  if g.expires_at <= p_now then raise exception 'lien expiré' using errcode = 'P0001'; end if;
  if g.used >= g.max_downloads then raise exception 'téléchargements épuisés' using errcode = 'P0001'; end if;

  if g.order_id is not null then
    if not exists (select 1 from public.orders o where o.id = g.order_id and o.status in ('paye', 'en_cours', 'livre')) then
      raise exception 'commande non réglée' using errcode = 'P0001';
    end if;
  elsif not exists (select 1 from public.lead_magnet_signups s where s.id = g.signup_id and s.confirmed_at is not null) then
    raise exception 'inscription non confirmée' using errcode = 'P0001';
  end if;

  select * into pr from public.products where id = g.product_id;
  if p_file_index is null or p_file_index < 0 then raise exception 'fichier introuvable' using errcode = 'P0001'; end if;
  v_file := pr.files -> p_file_index;
  if v_file is null or coalesce(v_file ->> 'path', '') = '' then
    raise exception 'fichier introuvable' using errcode = 'P0001';
  end if;

  update public.download_grants set used = used + 1, last_download_at = p_now where id = g.id;
  return jsonb_build_object('path', v_file ->> 'path', 'name', coalesce(v_file ->> 'name', 'fichier'),
                            'remaining', g.max_downloads - g.used - 1);
end $$;

-- Nouveau lien pour un acheteur dont les liens ont expiré ou sont épuisés : limité à 3 renouvellements.
create function public.renew_download_grant(p_grant_id uuid, p_actor text, p_days int default 30,
                                            p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.download_grants%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into g from public.download_grants where id = p_grant_id for update;
  if not found then raise exception 'lien invalide' using errcode = 'P0001'; end if;
  if g.order_id is null or not exists (select 1 from public.orders o where o.id = g.order_id and o.status in ('paye', 'en_cours', 'livre')) then
    raise exception 'renouvellement impossible' using errcode = 'P0001';
  end if;
  if g.renewals >= 3 then raise exception 'renouvellements épuisés' using errcode = 'P0001'; end if;
  update public.download_grants set used = 0, renewals = renewals + 1, expires_at = p_now + make_interval(days => p_days)
  where id = g.id;
  return jsonb_build_object('renewals', g.renewals + 1);
end $$;

-- ---------------------------------------------------------------------------
-- Sécurité par ligne
-- ---------------------------------------------------------------------------
alter table public.products enable row level security;
alter table public.cart_products enable row level security;
alter table public.lead_magnet_signups enable row level security;
alter table public.download_grants enable row level security;

create policy "products_public_select" on public.products for select to anon, authenticated using (active);
create policy "products_admin_all" on public.products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "cart_products_admin_select" on public.cart_products for select to authenticated using (public.is_admin());

-- Les inscrits ne sont lisibles que par l'administrateur (jamais par l'API publique).
create policy "lead_magnet_signups_admin_select" on public.lead_magnet_signups for select to authenticated
  using (public.is_admin());

-- Un acheteur voit ses propres droits (sans l'empreinte du jeton, retirée par les privilèges de colonne).
create policy "download_grants_own_select" on public.download_grants for select to authenticated
  using (order_id is not null and exists (select 1 from public.orders o where o.id = order_id and public.owns_client(o.client_id)));
create policy "download_grants_admin_select" on public.download_grants for select to authenticated using (public.is_admin());
revoke select on public.download_grants from anon, authenticated;
grant select (id, order_id, signup_id, product_id, expires_at, max_downloads, used, renewals, last_download_at, created_at)
  on public.download_grants to authenticated;
revoke select on public.lead_magnet_signups from anon, authenticated;
grant select (id, email, product_id, locale, consent, consent_at, token_sent_at, confirmed_at, ip_hash, created_at)
  on public.lead_magnet_signups to authenticated;

-- ---------------------------------------------------------------------------
-- Droits des fonctions : réservées au serveur
-- ---------------------------------------------------------------------------
revoke all on function public.create_product_order(jsonb, jsonb, text, text, text, text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.sign_contract(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, int, bigint, jsonb)
  from public, anon, authenticated;
revoke all on function public.issue_balance_invoice(uuid, text) from public, anon, authenticated;
revoke all on function public.mark_invoice_paid(uuid, text) from public, anon, authenticated;
revoke all on function public.consume_download(uuid, text, int, timestamptz) from public, anon, authenticated;
revoke all on function public.renew_download_grant(uuid, text, int, timestamptz) from public, anon, authenticated;
grant execute on function public.create_product_order(jsonb, jsonb, text, text, text, text, text, text, bigint) to service_role;
grant execute on function public.sign_contract(uuid, text, text, text) to service_role;
grant execute on function public.create_order(jsonb, jsonb, jsonb, text, text, text, text, jsonb, text, text, int, bigint, jsonb)
  to service_role;
grant execute on function public.issue_balance_invoice(uuid, text) to service_role;
grant execute on function public.mark_invoice_paid(uuid, text) to service_role;
grant execute on function public.consume_download(uuid, text, int, timestamptz) to service_role;
grant execute on function public.renew_download_grant(uuid, text, int, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Stockage privé des fichiers de produits (jamais d'URL publique)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('products', 'products', false, 52428800, null)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Contenu initial : AUCUN produit factice. Un seul produit de démonstration, masqué (active = false),
-- sans fichier ni prix. Les vrais produits et fichiers sont à fournir par le propriétaire.
-- ---------------------------------------------------------------------------
insert into public.products (slug, kind, title, description, languages, active) values
  ('produit-demonstration', 'gratuit',
   '{"fr":"Produit de démonstration (masqué)","en":"Demo product (hidden)","mg":"Vokatra fanehoan-kevitra (miafina)"}',
   '{"fr":"TODO_CONTENU : produit de démonstration, jamais affiché au public. Remplacez-le par vos vrais produits.","en":"TODO_CONTENU: demo product, never shown to the public. Replace it with your real products.","mg":"TODO_CONTENU : vokatra fanehoan-kevitra, tsy aseho amin''ny besinimaro."}',
   array['fr', 'en', 'mg'], false);
