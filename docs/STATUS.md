# AFLEC : état d'avancement

Dernière mise à jour : Prompt A (catalogue, fiches, contact, leads, admin).

## Fait et vérifié localement
- Next.js 16 (App Router), TypeScript strict, Tailwind 4, next-intl (fr par défaut, en), pnpm.
- Pages : accueil (catalogue de 6 forfaits, prix visibles), liste et fiches d'offres, réalisations (3 démonstrations, bandeau « Projet de démonstration »), à propos, contact, mentions légales, confidentialité, 404, erreur, sitemap, robots, JSON-LD `ProfessionalService`.
- Formulaire de contact : validation zod, honeypot, délai minimal de 3 s, limite de 3 demandes/heure par empreinte d'IP, enregistrement via `service_role`, e-mails Resend (interne + accusé), l'échec d'e-mail n'annule pas la demande.
- Admin : `/admin/login` (lien magique, réponse neutre), liste filtrable, détail avec statut et note, export CSV. `noindex`, exclu du sitemap.
- Migration `supabase/migrations/0001_init.sql` : `leads`, `admins`, `services` (colonnes `orderable`, `price_mga`, `price_eur_cents`, `delivery_days` 1 à 5, `deliverables`, `required_inputs`), RLS activée, prix de départ en hypothèses.
- `pnpm test` (12 tests), `pnpm typecheck`, `pnpm lint` (0 erreur), `pnpm build` : OK. Codes HTTP vérifiés en local sur `pnpm start`.
- CI GitHub : 1re exécution en échec (pnpm sans version ni `allowBuilds`) ; corrigé localement (`packageManager`, `pnpm-workspace.yaml`), à repousser. `db-migrate.yml` écrit, non exécuté.

## Base de données (vérifié)
- Migration 0001 appliquée le 2026-12-08 au projet Supabase AFLEC (`zivdjhnrngvbnubowvfj`, dédié, distinct de Dukaa) et inscrite dans `supabase_migrations.schema_migrations`. Les 3 tables ont la RLS activée ; 5 politiques.
- Test avec la clé publique : lecture de `leads` = liste vide (200), insertion refusée (RLS, 401), lecture de `services` = 6 lignes. Types générés dans `src/lib/supabase/database.types.ts`.
- Pas encore d'administrateur dans `admins` : à ajouter après la première connexion par lien magique.

## Logo
- Les 9 SVG officiels du fichier A sont dans `public/brand/`, extraits octet pour octet (hachages identiques aux fichiers servis). `pnpm brand:build` (sharp) génère les PNG, `src/app/icon.png`, `apple-icon.png`, `favicon.ico` et `public/brand/og.png` (1200x630, fond #F7F6F1) sans toucher aux SVG.
- Compact clair dans l'en-tête, compact sombre dans le pied de page (fond Ink), horizontal avec slogan sur l'accueil, PNG dans l'e-mail d'accusé.

## Non fait / bloqué
- Rien n'est en ligne : pas de projet Vercel, pas de déploiement. Le code est poussé sur https://github.com/MILATSARA/AFLEC (dépôt resté PUBLIC à la demande du propriétaire, aucun secret dans l'historique ; il est recommandé de le passer en privé).
- Le formulaire n'a pas été testé de bout en bout (pas de Supabase ni de Resend configurés).
- Anglais à relire. Lighthouse non mesuré.
- Panier, commande, paiement : Prompts B et C.

## Variables d'environnement (voir `.env.example`)
`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (serveur seulement), `RESEND_API_KEY`, `RESEND_FROM`, `LEAD_NOTIFY_TO`, `IP_HASH_SALT`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`.
Secrets GitHub pour les migrations : `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`.

## À compléter (`[À COMPLÉTER]`)
Mentions légales : identité, NIF, STAT, adresse. Confidentialité : responsable, durée de conservation, contact. E-mail et téléphone publics. Délai de réponse (48 h, à confirmer). Photo du fondateur.

## Prochaines étapes
Décisions : nouveau projet Supabase dédié, dépôt GitHub, domaine. Puis liaison, déploiement de prévisualisation, test réel du formulaire, Lighthouse.
