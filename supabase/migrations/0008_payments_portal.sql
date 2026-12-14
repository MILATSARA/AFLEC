-- Prompt 3 : paiements adaptables (manuel par défaut) et espace client
-- Numérotation : les migrations 0005 à 0007 appartiennent au Prompt 2, celle-ci est donc la 0008.
-- Montants : entiers en unité mineure (x100), comme les factures.

-- ---------------------------------------------------------------------------
-- Réglages (jamais de numéro ou de coordonnée en dur dans le code : tout se saisit dans l'admin)
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value) values
  ('payment_providers',
   '{"manual_mobile_money": true, "bank_transfer": false, "mvola_api": false, "orange_money_web": false, "card_international": false}'::jsonb),
  ('mobileMoneyAccounts', '[]'::jsonb),
  ('bankDetails', '{}'::jsonb),
  ('emailPreview', 'false'::jsonb)
on conflict (key) do nothing;

-- Les réglages d'affichage restent publics ; coordonnées de paiement et options d'envoi ne sont lues que par
-- le serveur (service_role) et l'admin : jamais exposées par l'API publique.
drop policy "site_settings_public_read" on public.site_settings;
create policy "site_settings_public_read" on public.site_settings
  for select to anon, authenticated
  using (key not in ('payment_providers', 'mobileMoneyAccounts', 'bankDetails', 'emailPreview')
         or public.is_admin());

-- ---------------------------------------------------------------------------
-- Paiements
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  provider text not null check (provider in
    ('manual_mobile_money', 'bank_transfer', 'mvola_api', 'orange_money_web', 'card_international', 'admin_entry')),
  provider_ref text not null check (length(provider_ref) between 3 and 80),
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency in ('MGA', 'EUR')),
  status text not null default 'en_attente'
    check (status in ('en_attente', 'en_verification', 'confirme', 'rejete', 'rembourse')),
  operator text check (operator is null or operator in ('mvola', 'orange_money', 'airtel_money')),
  proof_path text,
  payer_note text check (payer_note is null or length(payer_note) <= 1000),
  admin_note text check (admin_note is null or length(admin_note) <= 1000),
  confirmed_by text,
  confirmed_at timestamptz,
  rejected_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);
-- Une même référence de transaction ne sert qu'une fois ; un paiement rejeté libère sa référence.
create unique index payments_provider_ref_key on public.payments (provider, provider_ref) where status <> 'rejete';
create index payments_invoice_idx on public.payments (invoice_id, status);
create index payments_status_idx on public.payments (status, created_at desc);

-- Événements reçus des fournisseurs : l'unicité (provider, event_id) rend les webhooks idempotents.
create table public.webhook_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  outcome text not null default 'received'
    check (outcome in ('received', 'applied', 'ignored', 'unmatched', 'mismatch', 'failed')),
  payload jsonb not null default '{}'::jsonb,
  unique (provider, event_id)
);

-- ---------------------------------------------------------------------------
-- Projets, lots livrables, fichiers, messages
-- ---------------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null unique references public.contracts(id) on delete cascade,
  client_id uuid not null references public.clients(id),
  title jsonb not null,
  status text not null default 'en_attente_acompte'
    check (status in ('en_attente_acompte', 'en_cours', 'en_revue', 'termine', 'suspendu')),
  created_at timestamptz not null default now()
);
create index projects_client_idx on public.projects (client_id);

-- Les échéances (due_at, delivered_at) restent dans contract_lots : source unique de l'horloge des 5 jours,
-- déjà protégée et testée. Ici : l'état de la livraison côté client (validation, demande de correction).
create table public.deliverable_lots (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  contract_lot_id uuid not null unique references public.contract_lots(id) on delete cascade,
  lot_no int not null check (lot_no >= 1),
  title jsonb not null,
  status text not null default 'a_venir'
    check (status in ('a_venir', 'en_cours', 'livre', 'valide', 'a_corriger')),
  client_feedback text check (client_feedback is null or length(client_feedback) <= 2000),
  revision int not null default 0,
  validated_at timestamptz,
  correction_requested_at timestamptz,
  unique (project_id, lot_no)
);

create table public.deliverable_files (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.deliverable_lots(id) on delete cascade,
  storage_path text not null unique,
  name text not null check (length(name) between 1 and 200),
  size bigint not null check (size >= 0),
  uploaded_by text,
  uploaded_at timestamptz not null default now()
);
create index deliverable_files_lot_idx on public.deliverable_files (lot_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_kind text not null check (author_kind in ('client', 'admin')),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index messages_project_idx on public.messages (project_id, created_at);

-- Journal des notifications : chaque envoi (réel ou en prévisualisation) y laisse une trace, et l'unicité
-- (kind, entity_id, level, destinataire) garantit qu'un même événement n'envoie jamais deux fois le même e-mail.
create table public.notification_log (
  id bigint generated always as identity primary key,
  kind text not null,
  entity_id uuid not null,
  level int not null default 0,
  to_email text not null,
  locale text not null default 'fr',
  subject text not null,
  status text not null check (status in ('sent', 'preview', 'failed', 'skipped')),
  created_at timestamptz not null default now(),
  unique (kind, entity_id, level, to_email)
);
create index notification_log_created_idx on public.notification_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Audit : statuts des paiements, projets et lots
-- ---------------------------------------------------------------------------
create trigger payments_audit after insert or update of status on public.payments
  for each row execute function public.audit_status_change();
create trigger projects_audit after insert or update of status on public.projects
  for each row execute function public.audit_status_change();
create trigger deliverable_lots_audit after insert or update of status on public.deliverable_lots
  for each row execute function public.audit_status_change();

-- ---------------------------------------------------------------------------
-- Statut du projet : recalculé à chaque changement (acompte, livraison, validation)
-- ---------------------------------------------------------------------------
create function public.recompute_project(p_project uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_deposit timestamptz;
  v_total int;
  v_valid int;
  v_done int;
  v_new text;
begin
  if p_project is null then return; end if;
  select p.status, c.deposit_received_at into v_status, v_deposit
  from public.projects p join public.contracts c on c.id = p.contract_id
  where p.id = p_project for update of p;
  if not found or v_status = 'suspendu' then return; end if;
  select count(*), count(*) filter (where status = 'valide'), count(*) filter (where status in ('livre', 'valide'))
  into v_total, v_valid, v_done
  from public.deliverable_lots where project_id = p_project;
  v_new := case
    when v_deposit is null then 'en_attente_acompte'
    when v_total > 0 and v_valid = v_total then 'termine'
    when v_total > 0 and v_done = v_total then 'en_revue'
    else 'en_cours'
  end;
  if v_new <> v_status then update public.projects set status = v_new where id = p_project; end if;
end $$;

-- Création du projet (et de ses lots) quand le contrat est signé. Idempotent.
create function public.ensure_project(p_contract_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.contracts%rowtype;
  v_id uuid;
  v_ref text;
begin
  select * into c from public.contracts where id = p_contract_id;
  if not found or c.status <> 'signe' then return null; end if;
  select id into v_id from public.projects where contract_id = c.id;
  if v_id is null then
    v_ref := coalesce(c.body_snapshot ->> 'reference', '');
    insert into public.projects (contract_id, client_id, title, status)
    values (c.id, c.client_id,
            jsonb_build_object('fr', 'Projet ' || v_ref, 'en', 'Project ' || v_ref, 'mg', 'Tetikasa ' || v_ref),
            case when c.deposit_received_at is null then 'en_attente_acompte' else 'en_cours' end)
    returning id into v_id;
  end if;
  insert into public.deliverable_lots (project_id, contract_lot_id, lot_no, title, status)
  select v_id, cl.id, cl.lot_no, cl.label,
         case when cl.delivered_at is not null then 'livre' when cl.due_at is not null then 'en_cours' else 'a_venir' end
  from public.contract_lots cl where cl.contract_id = c.id
  on conflict (contract_lot_id) do nothing;
  perform public.recompute_project(v_id);
  return v_id;
end $$;

create function public.contracts_project_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'signe' and old.status is distinct from 'signe' then
    perform public.ensure_project(new.id);
  end if;
  if new.deposit_received_at is not null and old.deposit_received_at is null then
    perform public.recompute_project((select id from public.projects where contract_id = new.id));
  end if;
  return new;
end $$;
create trigger contracts_project_sync_trg after update of status, deposit_received_at on public.contracts
  for each row execute function public.contracts_project_sync();

-- Lot démarré (échéance fixée) ou livré : l'état client suit l'horloge, sans jamais la modifier.
create function public.sync_deliverable_lot()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_project uuid;
begin
  if new.delivered_at is not null and old.delivered_at is null then
    update public.deliverable_lots set status = 'livre'
    where contract_lot_id = new.id and status in ('a_venir', 'en_cours', 'a_corriger')
    returning project_id into v_project;
  elsif new.due_at is not null and old.due_at is null then
    update public.deliverable_lots set status = 'en_cours'
    where contract_lot_id = new.id and status = 'a_venir'
    returning project_id into v_project;
  end if;
  perform public.recompute_project(v_project);
  return new;
end $$;
create trigger contract_lots_sync_trg after update of due_at, delivered_at on public.contract_lots
  for each row execute function public.sync_deliverable_lot();

create function public.deliverable_lots_recompute()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_project(new.project_id);
  return new;
end $$;
create trigger deliverable_lots_recompute_trg after insert or update of status on public.deliverable_lots
  for each row execute function public.deliverable_lots_recompute();

-- Contrats déjà signés avant cette migration : projets créés maintenant.
select public.ensure_project(id) from public.contracts where status = 'signe';

-- ---------------------------------------------------------------------------
-- Opérations atomiques (service_role uniquement)
-- ---------------------------------------------------------------------------

-- Déclaration d'un paiement manuel. La facture, le montant et la référence sont contrôlés ici.
create function public.declare_payment(
  p_invoice_id uuid, p_provider text, p_ref text, p_operator text,
  p_amount_cents bigint, p_note text, p_ip_hash text, p_actor text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  i public.invoices%rowtype;
  v_ref text := upper(trim(coalesce(p_ref, '')));
  v_paid bigint;
  v_pending int;
  v_id uuid;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into i from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'facture introuvable' using errcode = 'P0002'; end if;
  if i.status <> 'emise' then
    raise exception 'facture non payable (statut %)', i.status using errcode = 'P0001';
  end if;
  if p_provider not in ('manual_mobile_money', 'bank_transfer', 'admin_entry') then
    raise exception 'moyen de paiement non déclarable' using errcode = 'P0001';
  end if;
  if length(v_ref) < 3 or length(v_ref) > 80 then
    raise exception 'référence invalide' using errcode = 'P0001';
  end if;
  select coalesce(sum(amount_cents), 0) into v_paid from public.payments
  where invoice_id = i.id and status = 'confirme';
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > i.total_cents - v_paid then
    raise exception 'montant invalide' using errcode = 'P0001';
  end if;
  select count(*) into v_pending from public.payments where invoice_id = i.id and status = 'en_verification';
  if v_pending >= 3 then
    raise exception 'trop de paiements en attente de vérification' using errcode = 'P0001';
  end if;
  insert into public.payments (invoice_id, provider, provider_ref, amount_cents, currency, status, operator,
                               payer_note, ip_hash)
  values (i.id, p_provider, v_ref, p_amount_cents, i.currency, 'en_verification', p_operator,
          nullif(trim(coalesce(p_note, '')), ''), p_ip_hash)
  returning id into v_id;
  return v_id;
end $$;

-- Confirmation : la facture est soldée quand les paiements confirmés atteignent son total. Pour une facture
-- d'acompte, l'horloge des 5 jours démarre (max signature, acompte) et le projet passe « en cours ». Idempotent.
create function public.confirm_payment(p_payment_id uuid, p_amount_cents bigint, p_actor text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.payments%rowtype;
  i public.invoices%rowtype;
  v_amount bigint;
  v_paid bigint;
  v_invoice_paid boolean := false;
  v_started boolean := false;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into p from public.payments where id = p_payment_id for update;
  if not found then raise exception 'paiement introuvable' using errcode = 'P0002'; end if;
  if p.status = 'confirme' then return jsonb_build_object('already', true); end if;
  if p.status not in ('en_attente', 'en_verification') then
    raise exception 'paiement non confirmable (statut %)', p.status using errcode = 'P0001';
  end if;
  select * into i from public.invoices where id = p.invoice_id for update;
  if i.status not in ('emise', 'payee') then
    raise exception 'facture non encaissable (statut %)', i.status using errcode = 'P0001';
  end if;
  v_amount := coalesce(p_amount_cents, p.amount_cents);
  if v_amount < 1 then raise exception 'montant invalide' using errcode = 'P0001'; end if;

  update public.payments set status = 'confirme', amount_cents = v_amount,
    confirmed_by = coalesce(p_actor, 'admin'), confirmed_at = now() where id = p.id;
  select coalesce(sum(amount_cents), 0) into v_paid from public.payments
  where invoice_id = i.id and status = 'confirme';

  if i.status = 'emise' and v_paid >= i.total_cents then
    if i.kind = 'acompte' and i.contract_id is not null then
      perform public.mark_deposit_received(i.contract_id, p_actor);
      v_started := true;
    end if;
    perform public.mark_invoice_paid(i.id, p_actor);
    v_invoice_paid := true;
  end if;
  return jsonb_build_object('already', false, 'invoice_paid', v_invoice_paid, 'deposit_started', v_started,
                            'paid_cents', v_paid, 'total_cents', i.total_cents,
                            'overpaid_cents', greatest(v_paid - i.total_cents, 0));
end $$;

create function public.reject_payment(p_payment_id uuid, p_reason text, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare p public.payments%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into p from public.payments where id = p_payment_id for update;
  if not found then raise exception 'paiement introuvable' using errcode = 'P0002'; end if;
  if p.status = 'rejete' then return; end if;
  if p.status not in ('en_attente', 'en_verification') then
    raise exception 'paiement non rejetable (statut %)', p.status using errcode = 'P0001';
  end if;
  update public.payments set status = 'rejete', rejected_at = now(),
    admin_note = nullif(trim(coalesce(p_reason, '')), '') where id = p.id;
end $$;

-- Validation ou demande de correction d'un lot par le client ; nouvelle livraison par l'admin.
create function public.validate_lot(p_lot_id uuid, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.deliverable_lots%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into l from public.deliverable_lots where id = p_lot_id for update;
  if not found then raise exception 'lot introuvable' using errcode = 'P0002'; end if;
  if l.status = 'valide' then return; end if;
  if l.status <> 'livre' then
    raise exception 'lot non livré (statut %)', l.status using errcode = 'P0001';
  end if;
  update public.deliverable_lots set status = 'valide', validated_at = now() where id = l.id;
end $$;

create function public.request_lot_correction(p_lot_id uuid, p_feedback text, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.deliverable_lots%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'client'), true);
  select * into l from public.deliverable_lots where id = p_lot_id for update;
  if not found then raise exception 'lot introuvable' using errcode = 'P0002'; end if;
  if l.status = 'a_corriger' then return; end if;
  if l.status <> 'livre' then
    raise exception 'correction impossible (statut %)', l.status using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_feedback, ''))) < 5 then
    raise exception 'précisez la correction demandée' using errcode = 'P0001';
  end if;
  update public.deliverable_lots set status = 'a_corriger', client_feedback = left(trim(p_feedback), 2000),
    correction_requested_at = now() where id = l.id;
end $$;

create function public.redeliver_lot(p_lot_id uuid, p_actor text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.deliverable_lots%rowtype;
begin
  perform set_config('app.actor', coalesce(p_actor, 'admin'), true);
  select * into l from public.deliverable_lots where id = p_lot_id for update;
  if not found then raise exception 'lot introuvable' using errcode = 'P0002'; end if;
  if l.status <> 'a_corriger' then
    raise exception 'aucune correction demandée (statut %)', l.status using errcode = 'P0001';
  end if;
  update public.deliverable_lots set status = 'livre', revision = revision + 1 where id = l.id;
end $$;

-- Rattachement d'un compte de connexion à la fiche client portant la même adresse (adresse vérifiée par le lien).
create function public.link_client_to_user(p_user_id uuid, p_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_client uuid; v_name text; v_locale text := 'fr';
begin
  update public.clients set owner_user_id = p_user_id
  where lower(email) = lower(p_email) and owner_user_id is null
  returning id into v_client;
  if v_client is null then
    select id into v_client from public.clients where owner_user_id = p_user_id and lower(email) = lower(p_email);
  end if;
  if v_client is not null then
    select name into v_name from public.clients where id = v_client;
    insert into public.profiles (user_id, role, full_name, locale) values (p_user_id, 'client', v_name, v_locale)
    on conflict (user_id) do nothing;
  end if;
  return v_client;
end $$;

revoke all on function public.recompute_project(uuid) from public, anon, authenticated;
revoke all on function public.ensure_project(uuid) from public, anon, authenticated;
revoke all on function public.contracts_project_sync() from public, anon, authenticated;
revoke all on function public.sync_deliverable_lot() from public, anon, authenticated;
revoke all on function public.deliverable_lots_recompute() from public, anon, authenticated;
revoke all on function public.declare_payment(uuid, text, text, text, bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.confirm_payment(uuid, bigint, text) from public, anon, authenticated;
revoke all on function public.reject_payment(uuid, text, text) from public, anon, authenticated;
revoke all on function public.validate_lot(uuid, text) from public, anon, authenticated;
revoke all on function public.request_lot_correction(uuid, text, text) from public, anon, authenticated;
revoke all on function public.redeliver_lot(uuid, text) from public, anon, authenticated;
revoke all on function public.link_client_to_user(uuid, text) from public, anon, authenticated;
grant execute on function public.recompute_project(uuid) to service_role;
grant execute on function public.ensure_project(uuid) to service_role;
grant execute on function public.declare_payment(uuid, text, text, text, bigint, text, text, text) to service_role;
grant execute on function public.confirm_payment(uuid, bigint, text) to service_role;
grant execute on function public.reject_payment(uuid, text, text) to service_role;
grant execute on function public.validate_lot(uuid, text) to service_role;
grant execute on function public.request_lot_correction(uuid, text, text) to service_role;
grant execute on function public.redeliver_lot(uuid, text) to service_role;
grant execute on function public.link_client_to_user(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- RLS : le client ne voit que son périmètre ; les écritures passent toutes par le serveur
-- ---------------------------------------------------------------------------
alter table public.payments enable row level security;
alter table public.webhook_events enable row level security;
alter table public.projects enable row level security;
alter table public.deliverable_lots enable row level security;
alter table public.deliverable_files enable row level security;
alter table public.messages enable row level security;
alter table public.notification_log enable row level security;

create policy "payments_own_select" on public.payments for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id and public.owns_client(i.client_id)));
create policy "payments_admin_all" on public.payments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "webhook_events_admin_select" on public.webhook_events for select to authenticated
  using (public.is_admin());

create policy "projects_own_select" on public.projects for select to authenticated
  using (public.owns_client(client_id));
create policy "projects_admin_all" on public.projects for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "deliverable_lots_own_select" on public.deliverable_lots for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and public.owns_client(p.client_id)));
create policy "deliverable_lots_admin_all" on public.deliverable_lots for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "deliverable_files_own_select" on public.deliverable_files for select to authenticated
  using (exists (
    select 1 from public.deliverable_lots l join public.projects p on p.id = l.project_id
    where l.id = lot_id and public.owns_client(p.client_id)));
create policy "deliverable_files_admin_all" on public.deliverable_files for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "messages_own_select" on public.messages for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and public.owns_client(p.client_id)));
create policy "messages_admin_all" on public.messages for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "notification_log_admin_select" on public.notification_log for select to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Stockage privé : livrables et preuves de paiement. Aucun accès direct ; URL signées courtes côté serveur.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('deliverables', 'deliverables', false, 52428800, null),
  ('payment-proofs', 'payment-proofs', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
