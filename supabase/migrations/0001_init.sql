-- AFLEC : schéma initial (leads, admins, catalogue de services)

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  full_name text not null,
  organisation text,
  email text not null,
  phone text,
  sector text not null default 'autre'
    check (sector in ('agriculture','peche','elevage','environnement','autre')),
  service text not null default 'diagnostic'
    check (service in ('diagnostic','tableau_de_bord','meal','etude','site','abonnement','autre')),
  message text not null,
  locale text not null default 'fr' check (locale in ('fr','en')),
  consent boolean not null,
  status text not null default 'nouveau'
    check (status in ('nouveau','contacte','devis_envoye','gagne','perdu')),
  internal_note text,
  ip_hash text
);

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Catalogue (lecture seule pour l'instant ; la commande arrive au Prompt B)
create table public.services (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name jsonb not null,
  description jsonb not null default '{}'::jsonb,
  orderable boolean not null default false,
  price_mga bigint,
  price_eur_cents bigint,
  delivery_days int not null default 5 check (delivery_days between 1 and 5),
  deliverables jsonb not null default '[]'::jsonb,
  required_inputs jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.leads enable row level security;
alter table public.admins enable row level security;
alter table public.services enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create policy "admins_select_self" on public.admins
  for select to authenticated using (user_id = auth.uid());
create policy "leads_admin_select" on public.leads
  for select to authenticated using (public.is_admin());
create policy "leads_admin_update" on public.leads
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "services_public_read" on public.services
  for select to anon, authenticated using (active);
create policy "services_admin_all" on public.services
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create index leads_created_at_idx on public.leads (created_at desc);
create index leads_ip_hash_idx on public.leads (ip_hash, created_at desc);

-- Prix de départ : HYPOTHÈSES, modifiables par l'admin.
insert into public.services (code, name, price_mga, delivery_days, orderable) values
  ('diagnostic', '{"fr":"Diagnostic Data","en":"Data Diagnostic"}', 500000, 5, false),
  ('tableau-de-bord', '{"fr":"Tableau de bord","en":"Dashboard"}', 1500000, 5, false),
  ('pack-meal', '{"fr":"Pack MEAL","en":"MEAL Pack"}', 4000000, 5, false),
  ('etude', '{"fr":"Étude économétrique ou enquête","en":"Econometric study or survey"}', 3000000, 5, false),
  ('site-impact', '{"fr":"Site ou page d''impact","en":"Impact website or page"}', 2000000, 5, false),
  ('abonnement', '{"fr":"Abonnement AFLEC Suivi","en":"AFLEC Follow-up subscription"}', 150000, 5, false);
