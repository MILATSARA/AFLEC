-- Prompt 1 : ressources (blog) et newsletter

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status text not null default 'brouillon' check (status in ('brouillon','publie')),
  title jsonb not null default '{}'::jsonb,
  excerpt jsonb not null default '{}'::jsonb,
  body jsonb not null default '{}'::jsonb,
  cover_path text,
  tags text[] not null default '{}',
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  locale text not null default 'fr' check (locale in ('fr','en','mg')),
  confirmed_at timestamptz,
  token_hash text,
  unsubscribed_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now()
);

create table public.newsletter_campaigns (
  id uuid primary key default gen_random_uuid(),
  subject jsonb not null,
  body jsonb not null,
  mode text not null check (mode in ('test','reel')),
  recipients int not null default 0,
  sent_by uuid references auth.users(id),
  sent_at timestamptz not null default now()
);

alter table public.posts enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.newsletter_campaigns enable row level security;

-- Articles : lecture publique des articles publiés seulement ; tout le reste réservé aux admins.
create policy "posts_public_read_published" on public.posts
  for select to anon, authenticated using (status = 'publie');
create policy "posts_admin_all" on public.posts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Abonnés et campagnes : visibles et modifiables par les admins seulement.
-- Les inscriptions publiques passent par le serveur (clé service_role), jamais par le navigateur.
create policy "subscribers_admin_all" on public.newsletter_subscribers
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "campaigns_admin_all" on public.newsletter_campaigns
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create index posts_published_idx on public.posts (published_at desc) where status = 'publie';
create index subscribers_ip_idx on public.newsletter_subscribers (ip_hash, created_at desc);
