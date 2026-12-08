# AFLEC : état d'avancement

Dernière mise à jour : fin du Prompt A (déployé). Prochaine étape : Prompt B.

## En ligne et vérifié (requêtes réelles, 2026-12-08)
- Site : https://aflec.vercel.app (Vercel, projet `milatsara/aflec`, déploiement automatique depuis `main`).
- Pages vérifiées en production : `/fr`, `/en`, offres et 6 fiches, réalisations, à propos, contact, mentions légales, confidentialité (200) ; page inexistante (404) ; `sitemap.xml`, `robots.txt`, `site.webmanifest`, icônes, image Open Graph (200) ; `/admin` redirige vers la connexion (307).
- En-têtes de sécurité présents : HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy.
- Lighthouse mobile (production) : accueil 95 / accessibilité 100 / bonnes pratiques 100 / SEO 100 ; contact 97 / 100 / 100 / 100.
- CI GitHub verte (installation, lint, types, tests, build). 12 tests Vitest.
- Base Supabase AFLEC (`zivdjhnrngvbnubowvfj`) : migration 0001 appliquée, RLS sur les 3 tables, 5 politiques ; avec la clé publique, `leads` illisible et non inscriptible, `services` lisible (6 lignes).
- Auth Supabase configurée : site_url `https://aflec.vercel.app`, redirections admin autorisées, inscription publique désactivée. Config versionnée dans `supabase/config.jsonc`.
- Compte administrateur créé (e-mail de notification) et inscrit dans `admins`.
- Logo : 9 SVG officiels du fichier A dans `public/brand/`, intacts ; PNG, icônes et image Open Graph générés par `pnpm brand:build`.

- Formulaire de contact testé en production : enregistrement en base OK (empreinte d'IP de 64 caractères, jamais l'IP en clair) ; 3 demandes acceptées puis la 4e refusée (« Trop de demandes »). Les 3 lignes de test ont été supprimées.

## Non terminé : à faire par le propriétaire
1. ~~`RESEND_API_KEY`~~ : en place (production et preview). Test du 2026-12-08 : demande enregistrée, aucune erreur d'envoi dans les journaux Vercel ; la réception réelle des 2 e-mails est à confirmer dans la boîte de réception du propriétaire. Une ligne de test (« TEST AFLEC e-mails ») reste dans `leads` : à supprimer.
2. Révoquer la clé Resend collée dans le chat ; en créer une nouvelle (accès « Sending access »).
3. Vérifier un domaine d'envoi dans Resend (SPF, DKIM, DMARC) ; sinon les e-mails ne partent qu'à l'adresse du compte Resend (`RESEND_FROM` = expéditeur de test).
4. E-mails de connexion admin : l'envoi intégré de Supabase est limité (2 par heure). Brancher Resend en SMTP dans Supabase après la vérification du domaine.
5. Dépôt GitHub `MILATSARA/AFLEC` : PUBLIC (choix du propriétaire). Recommandé : le passer en privé.
6. Passer `gh auth login` si l'on veut utiliser `gh` en local.

## Contenus `[À COMPLÉTER]` (visibles sur le site)
Mentions légales : identité, NIF, STAT, adresse. Confidentialité : responsable, durée de conservation, contact. E-mail et téléphone publics (`NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`). Délai de réponse (48 h à confirmer). Photo du fondateur. Anglais à faire relire. Textes légaux à valider par un juriste.

## Non fait (hors Prompt A)
Panier, commande, paiement, trilingue mg, newsletter, devis, contrats, factures (Prompts B à D). CSP stricte et test E2E Playwright (Prompt 7). Réception réelle des e-mails à confirmer par le propriétaire.

## Variables d'environnement
Déjà dans Vercel : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `IP_HASH_SALT`, `LEAD_NOTIFY_TO`, `RESEND_FROM`. Toutes les variables requises sont en place. Optionnelles : `NEXT_PUBLIC_SITE_URL` (sinon déduite de Vercel), `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`.
Secrets GitHub pour la migration automatique : `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`.
