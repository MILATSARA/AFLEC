-- Prompt 1 : trilingue (fr, en, mg) et réglages éditables du site

alter table public.leads drop constraint if exists leads_locale_check;
alter table public.leads
  add constraint leads_locale_check check (locale in ('fr','en','mg'));

create table public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;

-- Lecture publique (réglages d'affichage, jamais de secret) ; écriture réservée aux admins.
create policy "site_settings_public_read" on public.site_settings
  for select to anon, authenticated using (true);
create policy "site_settings_admin_write" on public.site_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Valeurs de départ. Le taux EUR est saisi par l'admin : jamais codé en dur.
insert into public.site_settings (key, value) values
  ('showPrices', 'true'::jsonb),
  ('showEur', 'false'::jsonb),
  ('eurRate', 'null'::jsonb);
