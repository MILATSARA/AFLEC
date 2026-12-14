-- Prompt 4 : abonnement « AFLEC Suivi » (revenu récurrent, paiement manuel par défaut)
-- Numérotation : le Prompt 4 prévoyait 0006 ; les migrations 0005 à 0009 existent déjà, celle-ci est la 0010.
-- Montants : entiers en unité mineure (x100), comme les factures. Dates de période : jours calendaires à Madagascar
-- (Indian/Antananarivo, UTC+3, sans heure d'été). La table des transitions d'état est la même que
-- src/lib/subscriptions/machine.ts (trigger subscriptions_guard).

-- ---------------------------------------------------------------------------
-- Numéros ABO-AAAA-NNNN et réglages
-- ---------------------------------------------------------------------------
alter table public.doc_counters drop constraint doc_counters_kind_check;
alter table public.doc_counters add constraint doc_counters_kind_check
  check (kind in ('quote', 'invoice', 'order', 'subscription'));

create or replace function public.next_doc_number(p_kind text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year int := extract(year from (now() at time zone 'Indian/Antananarivo'))::int;
  v_prefix text;
  v_n int;
begin
  v_prefix := case p_kind when 'quote' then 'DEV' when 'invoice' then 'FAC' when 'order' then 'CMD'
                          when 'subscription' then 'ABO' end;
  if v_prefix is null then
    raise exception 'type de document inconnu : %', p_kind using errcode = 'P0001';
  end if;
  insert into public.doc_counters (kind, year, last_value) values (p_kind, v_year, 1)
  on conflict (kind, year) do update set last_value = public.doc_counters.last_value + 1
  returning last_value into v_n;
  return v_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
end $$;

-- La souscription en ligne reste fermée tant que le propriétaire ne l'ouvre pas ; l'essai est désactivé (0 jour).
insert into public.site_settings (key, value) values
  ('subscriptionEnabled', 'false'::jsonb),
  ('subscriptionTrialDays', '0'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Formules
-- ---------------------------------------------------------------------------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9-]{2,40}$'),
  name jsonb not null,
  description jsonb not null default '{}'::jsonb,
  price_mga bigint not null check (price_mga >= 0),
  price_eur_cents bigint check (price_eur_cents is null or price_eur_cents >= 0),
  interval text not null check (interval in ('mois', 'trimestre', 'an')),
  included jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Une seule formule au départ ; le prix (150 000 Ar par mois) est une HYPOTHÈSE modifiable dans l'admin.
-- Les textes malgaches sont des ébauches à faire relire.
insert into public.plans (code, name, description, price_mga, interval, included) values (
  'suivi-mensuel',
  '{"fr": "Abonnement AFLEC Suivi", "en": "AFLEC Follow-up subscription", "mg": "Famandrihana AFLEC Fanarahana"}',
  '{"fr": "Mise à jour mensuelle de vos tableaux de bord, rapport mensuel et support.",
    "en": "Monthly update of your dashboards, a monthly report and support.",
    "mg": "Fanavaozana isam-bolana ny tabilao fanaraha-maso, tatitra isam-bolana ary fanampiana."}',
  150000,
  'mois',
  '{"fr": ["Mise à jour mensuelle de vos tableaux de bord", "Un rapport mensuel livré dans les 5 jours qui suivent le début de chaque période", "Un support pour vos questions sur les tableaux de bord et le rapport"],
    "en": ["Monthly update of your dashboards", "A monthly report delivered within 5 days of the start of each period", "Support for your questions about the dashboards and the report"],
    "mg": ["Fanavaozana isam-bolana ny tabilao fanaraha-maso anao", "Tatitra isam-bolana omena anao ao anatin''ny 5 andro aorian''ny fiandohan''ny vanim-potoana tsirairay", "Fanampiana amin''ny fanontanianao momba ny tabilao sy ny tatitra"]}'
) on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Abonnements
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default public.next_doc_number('subscription'),
  client_id uuid not null references public.clients(id),
  plan_id uuid not null references public.plans(id),
  -- Formule choisie pour la prochaine période (appliquée à l'émission de la prochaine facture).
  next_plan_id uuid references public.plans(id),
  status text not null default 'en_attente'
    check (status in ('en_attente', 'essai', 'active', 'impayee', 'suspendue', 'resiliee')),
  locale text not null default 'fr' check (locale in ('fr', 'en', 'mg')),
  currency text not null default 'MGA' check (currency in ('MGA', 'EUR')),
  -- Prix figé à la souscription : modifier une formule ne change pas le prix des abonnés actuels.
  price_cents bigint not null check (price_cents >= 0),
  interval_months smallint not null default 1 check (interval_months in (1, 3, 12)),
  started_at timestamptz not null default now(),
  -- Cycle : la période n part de billing_anchor + n x durée (sans dérive en fin de mois).
  billing_anchor date,
  period_no int not null default 0 check (period_no >= 0),
  current_period_start date,
  current_period_end date,
  trial_ends_on date,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  provider text not null default 'manual'
    check (provider in ('manual', 'mvola_api', 'orange_money_web', 'card_international')),
  provider_sub_ref text,
  idempotency_key text unique,
  public_token_hash text unique,
  terms_version text,
  accepted_at timestamptz,
  signer_name text,
  accepted_ip_hash text,
  created_at timestamptz not null default now(),
  check ((current_period_start is null) = (current_period_end is null)),
  check (current_period_end is null or current_period_end > current_period_start)
);
create index subscriptions_client_idx on public.subscriptions (client_id);
create index subscriptions_status_idx on public.subscriptions (status, current_period_end);
-- Un client n'a qu'un abonnement en cours par formule.
create unique index subscriptions_one_live_per_plan on public.subscriptions (client_id, plan_id)
  where status <> 'resiliee';

create table public.subscription_reports (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  -- Premier jour de la période concernée.
  period date not null,
  title jsonb not null default '{}'::jsonb,
  file_path text,
  due_at timestamptz not null,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  unique (subscription_id, period)
);
create index subscription_reports_due_idx on public.subscription_reports (due_at) where delivered_at is null;

-- Une facture d'abonnement porte sa période ; une seule facture en vigueur par période.
alter table public.invoices
  add column subscription_id uuid references public.subscriptions(id),
  add column period_start date,
  add column period_end date;
alter table public.invoices add constraint invoices_subscription_kind_check
  check (kind <> 'abonnement' or (subscription_id is not null and period_start is not null));
create unique index invoices_one_per_subscription_period on public.invoices (subscription_id, period_start)
  where kind = 'abonnement' and status <> 'annulee';
create index invoices_subscription_idx on public.invoices (subscription_id);

-- ---------------------------------------------------------------------------
-- Gardes et audit
-- ---------------------------------------------------------------------------
create function public.subscriptions_guard()
returns trigger language plpgsql as $$
begin
  if new.number is distinct from old.number
     or new.client_id is distinct from old.client_id
     or new.started_at is distinct from old.started_at
     or new.idempotency_key is distinct from old.idempotency_key
     or new.accepted_at is distinct from old.accepted_at
     or new.signer_name is distinct from old.signer_name
     or new.terms_version is distinct from old.terms_version then
    raise exception 'abonnement %: numéro, client et acceptation immuables', old.number using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (
       ('en_attente', 'active'), ('en_attente', 'resiliee'),
       ('essai', 'active'), ('essai', 'resiliee'),
       ('active', 'impayee'), ('active', 'resiliee'),
       ('impayee', 'active'), ('impayee', 'suspendue'), ('impayee', 'resiliee'),
       ('suspendue', 'active'), ('suspendue', 'resiliee')) then
    raise exception 'transition d''abonnement illégale : % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger subscriptions_guard_trg before update on public.subscriptions
  for each row execute function public.subscriptions_guard();
create trigger subscriptions_audit after insert or update of status on public.subscriptions
  for each row execute function public.audit_status_change();

-- ---------------------------------------------------------------------------
-- Calendrier (dates à Madagascar)
-- ---------------------------------------------------------------------------
create function public.sub_today(p_now timestamptz) returns date
language sql stable as $$ select (p_now at time zone 'Indian/Antananarivo')::date $$;

-- date + n mois, en ramenant le jour à la fin du mois (31 janvier + 1 mois = 28 février).
create function public.sub_add_months(p_date date, p_months int) returns date
language sql immutable as $$ select (p_date + make_interval(months => p_months))::date $$;

create function public.sub_interval_months(p_interval text) returns int
language sql immutable as $$ select case p_interval when 'mois' then 1 when 'trimestre' then 3 when 'an' then 12 end $$;

-- Minuit à Madagascar d'un jour calendaire.
create function public.sub_midnight(p_date date) returns timestamptz
language sql stable as $$ select p_date::timestamp at time zone 'Indian/Antananarivo' $$;

-- Annule les factures d'abonnement non réglées et sans paiement en cours de vérification.
create function public.sub_cancel_open_invoices(p_sub uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.invoices i set status = 'annulee'
  where i.subscription_id = p_sub and i.kind = 'abonnement' and i.status = 'emise'
    and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status in ('en_verification', 'confirme'));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Émission d'une facture de période (idempotente : une seule par période)
-- ---------------------------------------------------------------------------
create function public.issue_subscription_invoice(p_sub_id uuid, p_period_start date, p_due date, p_actor text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.subscriptions%rowtype;
  pl public.plans%rowtype;
  v_next public.plans%rowtype;
  v_invoice uuid;
  v_step int;
  v_end date;
  v_from text;
  v_to text;
  v_label jsonb;
begin
  perform set_config('app.actor', coalesce(p_actor, 'system'), true);
  select * into s from public.subscriptions where id = p_sub_id for update;
  if not found then raise exception 'abonnement introuvable' using errcode = 'P0002'; end if;

  select id into v_invoice from public.invoices
  where subscription_id = s.id and kind = 'abonnement' and period_start = p_period_start and status <> 'annulee';
  if found then return v_invoice; end if;

  -- Changement de formule demandé : il s'applique à cette facture (le prix de la nouvelle formule la fige).
  if s.next_plan_id is not null then
    select * into v_next from public.plans where id = s.next_plan_id and active;
    if found then
      update public.subscriptions set plan_id = v_next.id, price_cents = v_next.price_mga * 100, next_plan_id = null
      where id = s.id;
      s.plan_id := v_next.id;
      s.price_cents := v_next.price_mga * 100;
    else
      update public.subscriptions set next_plan_id = null where id = s.id;
    end if;
  end if;

  select * into pl from public.plans where id = s.plan_id;
  v_step := public.sub_interval_months(pl.interval);
  if s.status = 'active' and s.billing_anchor is not null and s.current_period_end = p_period_start
     and s.interval_months = v_step then
    v_end := public.sub_add_months(s.billing_anchor, (s.period_no + 2) * v_step);
  else
    v_end := public.sub_add_months(p_period_start, v_step);
  end if;

  v_from := to_char(p_period_start, 'DD/MM/YYYY');
  v_to := to_char(v_end - 1, 'DD/MM/YYYY');
  v_label := jsonb_build_object(
    'fr', (pl.name ->> 'fr') || ' — du ' || v_from || ' au ' || v_to,
    'en', coalesce(pl.name ->> 'en', pl.name ->> 'fr') || ' — from ' || v_from || ' to ' || v_to,
    'mg', coalesce(pl.name ->> 'mg', pl.name ->> 'fr') || ' — manomboka ny ' || v_from || ' hatramin''ny ' || v_to);

  insert into public.invoices (client_id, subscription_id, kind, status, currency, total_cents, due_date,
                               period_start, period_end)
  values (s.client_id, s.id, 'abonnement', 'emise', s.currency, s.price_cents, p_due, p_period_start, v_end)
  returning id into v_invoice;
  insert into public.invoice_lines (invoice_id, label, qty, unit_price_cents)
  values (v_invoice, v_label, 1, s.price_cents);
  return v_invoice;
end $$;

-- ---------------------------------------------------------------------------
-- Souscription (idempotente par clé ; le prix est recalculé depuis la table plans)
-- ---------------------------------------------------------------------------
create function public.subscribe(
  p_client jsonb, p_plan_code text, p_locale text, p_idempotency_key text, p_token_hash text,
  p_terms_version text, p_signer_name text, p_ip_hash text, p_expected_price_cents bigint, p_trial_days int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_existing public.subscriptions%rowtype;
  pl public.plans%rowtype;
  v_client uuid;
  v_sub uuid;
  v_number text;
  v_invoice uuid;
  v_today date := public.sub_today(now());
  v_trial_end date;
  v_status text;
begin
  perform set_config('app.actor', 'client:' || coalesce(p_client ->> 'email', '?'), true);
  if p_idempotency_key is null or length(p_idempotency_key) < 16 then
    raise exception 'clé d''idempotence requise' using errcode = 'P0001';
  end if;
  select * into v_existing from public.subscriptions where idempotency_key = p_idempotency_key;
  if found then
    select id into v_invoice from public.invoices
    where subscription_id = v_existing.id and kind = 'abonnement' order by created_at limit 1;
    return jsonb_build_object('created', false, 'subscription_id', v_existing.id, 'number', v_existing.number,
                              'invoice_id', v_invoice);
  end if;

  select * into pl from public.plans where code = p_plan_code and active;
  if not found then raise exception 'formule indisponible' using errcode = 'P0001'; end if;
  if p_expected_price_cents is not null and pl.price_mga * 100 <> p_expected_price_cents then
    raise exception 'prix modifié depuis l''affichage' using errcode = 'P0001';
  end if;
  if p_trial_days is null or p_trial_days < 0 or p_trial_days > 30 then
    raise exception 'durée d''essai invalide' using errcode = 'P0001';
  end if;
  if p_locale not in ('fr', 'en', 'mg') then p_locale := 'fr'; end if;

  select id into v_client from public.clients where lower(email) = lower(p_client ->> 'email');
  if v_client is null then
    insert into public.clients (name, organisation, email, phone, country)
    values (p_client ->> 'name', nullif(p_client ->> 'organisation', ''), p_client ->> 'email',
            nullif(p_client ->> 'phone', ''), nullif(p_client ->> 'country', ''))
    returning id into v_client;
  end if;
  if exists (select 1 from public.subscriptions where client_id = v_client and plan_id = pl.id and status <> 'resiliee') then
    raise exception 'abonnement déjà en cours' using errcode = 'P0001';
  end if;

  v_status := case when p_trial_days > 0 then 'essai' else 'en_attente' end;
  v_trial_end := case when p_trial_days > 0 then v_today + p_trial_days end;
  insert into public.subscriptions (client_id, plan_id, status, locale, currency, price_cents, interval_months,
                                    current_period_start, current_period_end, trial_ends_on, idempotency_key,
                                    public_token_hash, terms_version, accepted_at, signer_name, accepted_ip_hash)
  values (v_client, pl.id, v_status, p_locale, 'MGA', pl.price_mga * 100, public.sub_interval_months(pl.interval),
          case when p_trial_days > 0 then v_today end, v_trial_end, v_trial_end, p_idempotency_key,
          p_token_hash, p_terms_version, now(), nullif(trim(p_signer_name), ''), p_ip_hash)
  returning id, number into v_sub, v_number;

  -- Première facture : sans essai elle est due sous 7 jours ; avec essai, elle est due à la fin de l'essai.
  v_invoice := public.issue_subscription_invoice(
    v_sub, coalesce(v_trial_end, v_today), coalesce(v_trial_end, v_today + 7), 'client:' || coalesce(p_client ->> 'email', '?'));
  return jsonb_build_object('created', true, 'subscription_id', v_sub, 'number', v_number, 'invoice_id', v_invoice);
end $$;

-- ---------------------------------------------------------------------------
-- Paiement confirmé : la période est accordée, le rapport de la période est planifié
-- ---------------------------------------------------------------------------
create function public.apply_subscription_payment(p_invoice_id uuid, p_actor text, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  i public.invoices%rowtype;
  s public.subscriptions%rowtype;
  pl public.plans%rowtype;
  v_today date := public.sub_today(p_now);
  v_step int;
  v_granted date;
  v_anchor date;
  v_no int;
  v_start date;
  v_end date;
begin
  perform set_config('app.actor', coalesce(p_actor, 'system'), true);
  select * into i from public.invoices where id = p_invoice_id;
  if not found or i.kind <> 'abonnement' or i.subscription_id is null then return; end if;
  select * into s from public.subscriptions where id = i.subscription_id for update;

  if s.status = 'resiliee' then
    -- Paiement reçu après la résiliation : rien n'est accordé, le propriétaire est invité à rembourser.
    insert into public.audit_log (actor, action, entity, entity_id, meta)
    values (coalesce(p_actor, 'system'), 'payment_after_cancel', 'subscriptions', s.id,
            jsonb_build_object('invoice', i.number, 'amount_cents', i.total_cents));
    return;
  end if;

  select * into pl from public.plans where id = s.plan_id;
  v_step := public.sub_interval_months(pl.interval);
  v_granted := greatest(i.period_start, v_today);
  -- Renouvellement enchaîné : abonnement actif, facture de la période suivante, réglée avant son début.
  if s.status = 'active' and s.billing_anchor is not null and i.period_start = s.current_period_end
     and i.period_start >= v_today and s.interval_months = v_step then
    v_anchor := s.billing_anchor;
    v_no := s.period_no + 1;
  else
    -- Première période, fin d'essai, reprise après retard ou changement de durée : nouveau cycle ancré.
    v_anchor := v_granted;
    v_no := 0;
  end if;
  v_start := public.sub_add_months(v_anchor, v_no * v_step);
  v_end := public.sub_add_months(v_anchor, (v_no + 1) * v_step);

  update public.subscriptions
  set status = 'active', billing_anchor = v_anchor, period_no = v_no, interval_months = v_step,
      current_period_start = v_start, current_period_end = v_end
  where id = s.id;

  -- Le délai de 5 jours court à partir du dernier des deux instants : début de la période, paiement confirmé.
  insert into public.subscription_reports (subscription_id, period, due_at)
  values (s.id, v_start, greatest(public.sub_midnight(v_start), p_now) + interval '5 days')
  on conflict (subscription_id, period) do nothing;
end $$;

-- Point d'entrée unique de l'encaissement d'une facture : on y branche l'abonnement.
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
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Résiliation, réactivation, changement de formule
-- ---------------------------------------------------------------------------
-- Effective en fin de période payée ; immédiate quand aucune période payée ne court (jamais payé, impayé, suspendu).
create function public.request_subscription_cancel(p_sub_id uuid, p_actor text, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.subscriptions%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into s from public.subscriptions where id = p_sub_id for update;
  if not found then raise exception 'abonnement introuvable' using errcode = 'P0002'; end if;
  if s.status = 'resiliee' then
    return jsonb_build_object('already', true, 'immediate', true, 'status', 'resiliee');
  end if;
  if s.status in ('en_attente', 'impayee', 'suspendue') then
    update public.subscriptions set status = 'resiliee', canceled_at = p_now, cancel_at_period_end = false where id = s.id;
    perform public.sub_cancel_open_invoices(s.id);
    return jsonb_build_object('already', false, 'immediate', true, 'status', 'resiliee');
  end if;
  if s.cancel_at_period_end then
    return jsonb_build_object('already', true, 'immediate', false, 'status', s.status,
                              'effective_on', s.current_period_end);
  end if;
  update public.subscriptions set cancel_at_period_end = true, canceled_at = p_now where id = s.id;
  perform public.sub_cancel_open_invoices(s.id);
  return jsonb_build_object('already', false, 'immediate', false, 'status', s.status,
                            'effective_on', s.current_period_end);
end $$;

create function public.reactivate_subscription(p_sub_id uuid, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.subscriptions%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into s from public.subscriptions where id = p_sub_id for update;
  if not found then raise exception 'abonnement introuvable' using errcode = 'P0002'; end if;
  if s.status not in ('active', 'essai') or not s.cancel_at_period_end then
    raise exception 'réactivation impossible' using errcode = 'P0001';
  end if;
  update public.subscriptions set cancel_at_period_end = false, canceled_at = null where id = s.id;
end $$;

create function public.change_subscription_plan(p_sub_id uuid, p_plan_code text, p_actor text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.subscriptions%rowtype;
  pl public.plans%rowtype;
  v_open public.invoices%rowtype;
  v_invoice uuid;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into s from public.subscriptions where id = p_sub_id for update;
  if not found then raise exception 'abonnement introuvable' using errcode = 'P0002'; end if;
  if s.status <> 'active' or s.cancel_at_period_end then
    raise exception 'changement de formule impossible' using errcode = 'P0001';
  end if;
  select * into pl from public.plans where code = p_plan_code and active;
  if not found then raise exception 'formule indisponible' using errcode = 'P0001'; end if;
  if pl.id = s.plan_id then
    update public.subscriptions set next_plan_id = null where id = s.id;
    return jsonb_build_object('changed', false);
  end if;
  update public.subscriptions set next_plan_id = pl.id where id = s.id;

  -- La facture de la période suivante est déjà émise : on la refait au tarif de la nouvelle formule.
  select * into v_open from public.invoices
  where subscription_id = s.id and kind = 'abonnement' and status = 'emise' and period_start = s.current_period_end;
  if found then
    if exists (select 1 from public.payments where invoice_id = v_open.id and status in ('en_verification', 'confirme')) then
      raise exception 'paiement en cours de vérification' using errcode = 'P0001';
    end if;
    update public.invoices set status = 'annulee' where id = v_open.id;
    v_invoice := public.issue_subscription_invoice(s.id, s.current_period_end, v_open.due_date, p_actor);
  end if;
  return jsonb_build_object('changed', true, 'plan', pl.code, 'invoice_id', v_invoice);
end $$;

-- ---------------------------------------------------------------------------
-- Rapports mensuels
-- ---------------------------------------------------------------------------
create function public.deliver_subscription_report(p_report_id uuid, p_path text, p_actor text)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.subscription_reports%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into r from public.subscription_reports where id = p_report_id for update;
  if not found then raise exception 'rapport introuvable' using errcode = 'P0002'; end if;
  if p_path is null or length(p_path) < 3 then raise exception 'fichier requis' using errcode = 'P0001'; end if;
  update public.subscription_reports set file_path = p_path, delivered_at = coalesce(delivered_at, now())
  where id = r.id;
  return r.subscription_id;
end $$;

-- ---------------------------------------------------------------------------
-- Facturation périodique : idempotente (relancée, elle n'écrit rien de plus). `p_only` limite le passage à un abonnement.
-- ---------------------------------------------------------------------------
create function public.subscription_billing_run(p_now timestamptz default now(), p_actor text default 'cron', p_only uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := public.sub_today(p_now);
  r record;
  s public.subscriptions%rowtype;
  v_issued jsonb := '[]'::jsonb;
  v_changes jsonb := '[]'::jsonb;
  v_late jsonb;
  v_overdue int;
  v_id uuid;
begin
  perform set_config('app.actor', coalesce(p_actor, 'cron'), true);

  -- 1. Résiliation demandée et fin de période atteinte.
  for r in select id from public.subscriptions
           where cancel_at_period_end and status in ('active', 'essai') and current_period_end <= v_today
             and (p_only is null or id = p_only)
           order by created_at loop
    select * into s from public.subscriptions where id = r.id for update;
    if s.status in ('active', 'essai') and s.cancel_at_period_end and s.current_period_end <= v_today then
      update public.subscriptions set status = 'resiliee' where id = s.id;
      perform public.sub_cancel_open_invoices(s.id);
      v_changes := v_changes || jsonb_build_object('subscription_id', s.id, 'from', s.status, 'to', 'resiliee',
                                                   'reason', 'period_ended_cancelled');
    end if;
  end loop;

  -- 2. Essai non converti : 7 jours après sa fin, sans paiement.
  for r in select id from public.subscriptions
           where status = 'essai' and not cancel_at_period_end and trial_ends_on is not null
             and trial_ends_on + 7 <= v_today and (p_only is null or id = p_only)
             and not exists (select 1 from public.invoices i join public.payments p on p.invoice_id = i.id
                             where i.subscription_id = subscriptions.id and p.status = 'en_verification')
           order by created_at loop
    select * into s from public.subscriptions where id = r.id for update;
    if s.status = 'essai' then
      update public.subscriptions set status = 'resiliee' where id = s.id;
      perform public.sub_cancel_open_invoices(s.id);
      v_changes := v_changes || jsonb_build_object('subscription_id', s.id, 'from', 'essai', 'to', 'resiliee',
                                                   'reason', 'trial_lapsed');
    end if;
  end loop;

  -- 3. Première facture jamais payée, 15 jours après son échéance : le dossier est clos.
  for r in select distinct s2.id from public.subscriptions s2
           join public.invoices i on i.subscription_id = s2.id and i.kind = 'abonnement' and i.status = 'emise'
           where s2.status = 'en_attente' and i.due_date + 15 <= v_today and (p_only is null or s2.id = p_only)
             and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status = 'en_verification') loop
    select * into s from public.subscriptions where id = r.id for update;
    if s.status = 'en_attente' then
      update public.subscriptions set status = 'resiliee' where id = s.id;
      perform public.sub_cancel_open_invoices(s.id);
      v_changes := v_changes || jsonb_build_object('subscription_id', s.id, 'from', 'en_attente', 'to', 'resiliee',
                                                   'reason', 'abandoned');
    end if;
  end loop;

  -- 4. Facture échue : « impayée » à J+7, « suspendue » à J+15 (toujours par « impayée »).
  for r in select s2.id, i.id as invoice_id, i.due_date from public.subscriptions s2
           join public.invoices i on i.subscription_id = s2.id and i.kind = 'abonnement' and i.status = 'emise'
           where s2.status in ('active', 'impayee') and i.due_date + 7 <= v_today and (p_only is null or s2.id = p_only)
             and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status = 'en_verification')
           order by i.due_date loop
    select * into s from public.subscriptions where id = r.id for update;
    v_overdue := v_today - r.due_date;
    if s.status = 'active' and v_overdue >= 7 then
      update public.subscriptions set status = 'impayee' where id = s.id;
      s.status := 'impayee';
      v_changes := v_changes || jsonb_build_object('subscription_id', s.id, 'from', 'active', 'to', 'impayee',
                                                   'reason', 'overdue_7', 'invoice_id', r.invoice_id);
    end if;
    if s.status = 'impayee' and v_overdue >= 15 then
      update public.subscriptions set status = 'suspendue' where id = s.id;
      v_changes := v_changes || jsonb_build_object('subscription_id', s.id, 'from', 'impayee', 'to', 'suspendue',
                                                   'reason', 'overdue_15', 'invoice_id', r.invoice_id);
    end if;
  end loop;

  -- 5. Facture de la période suivante, à J-7 de la fin de la période en cours.
  for r in select id from public.subscriptions
           where status = 'active' and not cancel_at_period_end and current_period_end is not null
             and current_period_end - 7 <= v_today and (p_only is null or id = p_only)
           order by current_period_end loop
    select * into s from public.subscriptions where id = r.id for update;
    if s.status = 'active' and not s.cancel_at_period_end
       and not exists (select 1 from public.invoices
                       where subscription_id = s.id and kind = 'abonnement' and period_start = s.current_period_end
                         and status <> 'annulee') then
      v_id := public.issue_subscription_invoice(s.id, s.current_period_end, greatest(s.current_period_end, v_today), p_actor);
      v_issued := v_issued || jsonb_build_object('subscription_id', s.id, 'invoice_id', v_id);
    end if;
  end loop;

  -- 6. Rapports en retard (alerte de dépassement des 5 jours).
  select coalesce(jsonb_agg(jsonb_build_object('report_id', rp.id, 'subscription_id', rp.subscription_id,
                                               'period', rp.period, 'due_at', rp.due_at) order by rp.due_at), '[]'::jsonb)
  into v_late
  from public.subscription_reports rp
  where rp.delivered_at is null and rp.due_at < p_now and (p_only is null or rp.subscription_id = p_only);

  return jsonb_build_object('today', v_today, 'issued', v_issued, 'changes', v_changes, 'late_reports', v_late);
end $$;

-- ---------------------------------------------------------------------------
-- Droits : toutes les fonctions sont réservées au serveur
-- ---------------------------------------------------------------------------
revoke all on function public.next_doc_number(text) from public, anon, authenticated;
revoke all on function public.subscriptions_guard() from public, anon, authenticated;
revoke all on function public.sub_today(timestamptz) from public, anon, authenticated;
revoke all on function public.sub_add_months(date, int) from public, anon, authenticated;
revoke all on function public.sub_interval_months(text) from public, anon, authenticated;
revoke all on function public.sub_midnight(date) from public, anon, authenticated;
revoke all on function public.sub_cancel_open_invoices(uuid) from public, anon, authenticated;
revoke all on function public.issue_subscription_invoice(uuid, date, date, text) from public, anon, authenticated;
revoke all on function public.subscribe(jsonb, text, text, text, text, text, text, text, bigint, int) from public, anon, authenticated;
revoke all on function public.apply_subscription_payment(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.mark_invoice_paid(uuid, text) from public, anon, authenticated;
revoke all on function public.request_subscription_cancel(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.reactivate_subscription(uuid, text) from public, anon, authenticated;
revoke all on function public.change_subscription_plan(uuid, text, text) from public, anon, authenticated;
revoke all on function public.deliver_subscription_report(uuid, text, text) from public, anon, authenticated;
revoke all on function public.subscription_billing_run(timestamptz, text, uuid) from public, anon, authenticated;

grant execute on function public.next_doc_number(text) to service_role;
grant execute on function public.sub_today(timestamptz) to service_role;
grant execute on function public.sub_add_months(date, int) to service_role;
grant execute on function public.sub_interval_months(text) to service_role;
grant execute on function public.sub_midnight(date) to service_role;
grant execute on function public.sub_cancel_open_invoices(uuid) to service_role;
grant execute on function public.issue_subscription_invoice(uuid, date, date, text) to service_role;
grant execute on function public.subscribe(jsonb, text, text, text, text, text, text, text, bigint, int) to service_role;
grant execute on function public.apply_subscription_payment(uuid, text, timestamptz) to service_role;
grant execute on function public.mark_invoice_paid(uuid, text) to service_role;
grant execute on function public.request_subscription_cancel(uuid, text, timestamptz) to service_role;
grant execute on function public.reactivate_subscription(uuid, text) to service_role;
grant execute on function public.change_subscription_plan(uuid, text, text) to service_role;
grant execute on function public.deliver_subscription_report(uuid, text, text) to service_role;
grant execute on function public.subscription_billing_run(timestamptz, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Sécurité par ligne
-- ---------------------------------------------------------------------------
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_reports enable row level security;

create policy "plans_public_select" on public.plans for select to anon, authenticated
  using (active or public.is_admin());
create policy "plans_admin_all" on public.plans for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "subscriptions_own_select" on public.subscriptions for select to authenticated
  using (public.owns_client(client_id));
create policy "subscriptions_admin_all" on public.subscriptions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Rapports gelés pendant la suspension : le client ne les voit plus tant que la facture n'est pas réglée.
create policy "subscription_reports_own_select" on public.subscription_reports for select to authenticated
  using (exists (select 1 from public.subscriptions s
                 where s.id = subscription_id and s.status <> 'suspendue' and public.owns_client(s.client_id)));
create policy "subscription_reports_admin_all" on public.subscription_reports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Stockage privé des rapports : aucun accès direct, URL signées courtes côté serveur
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('reports', 'reports', false, 52428800, null)
on conflict (id) do nothing;
