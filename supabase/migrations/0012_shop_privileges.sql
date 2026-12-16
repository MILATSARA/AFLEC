-- Prompt 5 (suite) : durcissement des droits de la boutique et durée de facturation dans la vue du catalogue.
--
-- 1. Les chemins des fichiers d'un produit (colonne `files`) ne sont lisibles que par le serveur : un visiteur ou un
--    client connecté peut lire la fiche publique d'un produit actif, jamais la liste de ses fichiers. Le bucket
--    `products` reste privé et sans aucune politique de lecture : seul le serveur délivre des URL signées.
revoke select on public.products from anon, authenticated;
grant select (id, slug, kind, title, description, sectors, price_mga, price_eur_cents, cover_path, languages, active, created_at, updated_at)
  on public.products to anon, authenticated;

-- 2. La vue du catalogue indique la durée de facturation d'une formule d'abonnement (mois, trimestre, an).
create or replace view public.catalog_items with (security_invoker = true) as
  select 'forfait'::text as item_type, s.code as slug, s.name as title, s.description, s.price_mga, s.price_eur_cents,
         s.delivery_days, null::text as kind, s.sectors, '{}'::text[] as languages, s.orderable as orderable, s.active,
         null::text as billing_interval
  from public.services s
  where s.code <> 'abonnement'
  union all
  select 'produit', p.slug, p.title, p.description, p.price_mga, p.price_eur_cents,
         null::int, p.kind, p.sectors, p.languages, (p.kind = 'payant'), p.active, null::text
  from public.products p
  union all
  select 'abonnement', pl.code, pl.name, pl.description, pl.price_mga, pl.price_eur_cents,
         null::int, null::text, '{}'::text[], '{}'::text[], false, pl.active, pl.interval
  from public.plans pl;
grant select on public.catalog_items to anon, authenticated;
