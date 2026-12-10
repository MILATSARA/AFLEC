# AFLEC : état d'avancement

Dernière mise à jour : 2026-12-09. Prompts A et 1 terminés, fusionnés dans `main`, déployés et vérifiés par requêtes réelles. Prochaine étape : Prompt 2 (clients, devis, contrats, factures, commande directe).

## En ligne et vérifié (requêtes réelles sur https://aflec.vercel.app, 2026-12-09)
- 13 pages en `fr`, `en` et `mg` : accueil, offres + fiche, méthode, secteurs, réalisations, ressources, FAQ, à propos, contact, mentions légales, confidentialité, CGV : toutes 200. Pages de newsletter (confirmation, désinscription) 200 ; `sitemap.xml`, `robots.txt`, flux RSS `/{fr,en,mg}/ressources/rss.xml` 200 ; page inconnue 404.
- Détection de langue : `Accept-Language` mg → `/mg`, en → `/en`, de ou absent → `/fr` (redirection 307).
- Admin : `/admin`, `/admin/ressources`, `/admin/newsletter`, `/admin/reglages` redirigent vers la connexion (307). API de désinscription un clic : GET refusé (405), POST avec fausse signature refusé (400).
- Tests de bout en bout Playwright exécutés contre la production (5 réussis) : formulaire de contact en `mg` (ligne `leads` avec `locale = mg`, puis supprimée), inscription newsletter (ligne en attente de confirmation, seule l'empreinte du jeton stockée, faux jeton refusé, ligne supprimée), parcours des 13 pages dans les 3 langues sans clé manquante, menu mobile au clavier. Aucune ligne de test ne reste en base.
- CI GitHub verte sur `main` : lint, types, `i18n:check`, 46 tests Vitest, build. La migration automatique est ignorée tant que les secrets GitHub sont absents.
- Base Supabase : migrations 0001 à 0004 appliquées et enregistrées. RLS sur les 7 tables (`leads`, `admins`, `services`, `site_settings`, `posts`, `newsletter_subscribers`, `newsletter_campaigns`).
- Lighthouse mobile (production, machine chargée donc variable) : accessibilité, bonnes pratiques et SEO à 100 partout. Performance : contact 88 à 98 (médiane environ 92), accueil 82 à 91 (médiane environ 85). Le poids JavaScript est inchangé depuis la mesure de Prompt A (176 puis 178 Ko) ; l'écart vient du temps de blocage, très variable d'une mesure à l'autre. **Objectif ≥ 90 sur l'accueil non confirmé** : à remesurer avec PageSpeed Insights.

## Ce qui a été construit (Prompt 1)
- Trois langues, formats par langue (Ariary par défaut, euro en option avec taux saisi dans l'admin), hreflang et `x-default`, Open Graph par langue, JSON-LD `Organization`, `ProfessionalService`, `FAQPage`, `Article`.
- Ressources en Markdown (repli sur le français avec bandeau de langue), flux RSS par langue.
- Newsletter à double consentement : inscription, e-mail de confirmation, page avec bouton (l'ouverture du lien ne confirme rien), jeton valable 7 jours, à usage unique, stocké haché ; limite de 5 adresses par heure et par IP et 1 e-mail de confirmation toutes les 10 minutes par adresse ; désinscription par lien signé (HMAC) et en un clic (`List-Unsubscribe`).
- Admin : `/admin/reglages` (prix visibles, euro, taux), `/admin/ressources` (éditeur à 3 onglets avec aperçu), `/admin/newsletter` (envoi test à l'administrateur ou envoi réel avec saisie de « ENVOYER », historique). Aucun envoi automatique.

## Non vérifié en conditions réelles (à tester par le propriétaire une fois connecté en admin)
- Éditeur d'articles, réglages et envoi de newsletter : code écrit, typé et compilé, mais jamais exercé dans une session admin (connexion par lien magique).
- Réception réelle de l'e-mail de confirmation de la newsletter : l'expéditeur de test Resend ne livre qu'à l'adresse du compte.
- Aucun envoi réel de newsletter n'a été fait.
- Un e-mail de notification a été envoyé au propriétaire lors du test E2E du formulaire de contact (lead de test supprimé).

## Écarts avec la spécification, à connaître
- `showPrices` vaut **vrai** par défaut (modèle boutique, prix visibles), alors que le fichier 03 dit faux.
- Réalisations : trois études de cas de démonstration, clairement étiquetées « Projet de démonstration » (héritées du Prompt A). Le fichier 03 demande une page vide tant qu'il n'y a rien de vérifiable : à trancher.
- Migration 0004 utilisée pour le suivi du jeton de newsletter : la migration commerciale du Prompt 2 sera donc la 0005.
- Aucune pull request : `gh` n'est pas connecté sur cette machine. La branche `feat/i18n-content` a eu sa CI verte (exécutée sur les branches `feat/**`), puis fusion `--no-ff` dans `main`. `gh auth login` permettrait de créer de vraies PR pour les prochains prompts.
- Le back-office reste en français (usage interne).

## À fournir ou à faire par le propriétaire
1. **Relire le malagasy** : 289 clés, toutes des ébauches ; `pnpm i18n:review` les liste, `messages/_review.json` suit l'état. L'anglais aussi mérite une relecture.
2. Révoquer la clé Resend collée dans le chat ; en créer une nouvelle (accès « Sending access »).
3. Vérifier un domaine d'envoi dans Resend (SPF, DKIM, DMARC) : sans cela, e-mails de confirmation et newsletters ne partent qu'à l'adresse du compte Resend.
4. E-mails de connexion admin : l'envoi intégré de Supabase est limité (2 par heure). Brancher Resend en SMTP après la vérification du domaine.
5. Dépôt GitHub `MILATSARA/AFLEC` : PUBLIC (choix du propriétaire). Recommandé : le passer en privé.
6. `gh auth login` (voir plus haut) ; secrets GitHub `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID` pour la migration automatique.

## Contenus `[À COMPLÉTER]` visibles sur le site
Mentions légales : identité, NIF, STAT, adresse. Confidentialité : responsable, pays de stockage des données, durée de conservation, adresse de contact. **CGV : squelette entier**, à rédiger avec un juriste (objet, prix et taxes, paiement, délais précis, obligations du client, propriété intellectuelle, confidentialité, responsabilité, droit applicable). E-mail et téléphone publics (`NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`). Délai de réponse (48 h à confirmer). Photo du fondateur. Aucune preuve ni référence client n'est affichée : rien de vérifiable n'a été fourni. Textes légaux à valider par un juriste.

## Non fait (Prompts suivants)
Clients, devis, contrats, factures, panier et commande (Prompt 2) ; paiements, espace client, abonnement, boutique unifiée (Prompts 3 à 5) ; rendez-vous, diagnostic, pilotage, CSP stricte, conformité et mise en production (Prompts 6 et 7). Image de couverture des articles (`cover_path` prévu en base, pas encore branché).

## Variables d'environnement
Dans Vercel (production et preview) : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, `LEAD_NOTIFY_TO`, `IP_HASH_SALT`, **`NEWSLETTER_SECRET`** (nouveau : signe les liens de désinscription ; sans lui, l'envoi de newsletter est refusé). Optionnelles : `NEXT_PUBLIC_SITE_URL` (sinon déduite de Vercel), `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`.
Tests E2E : `E2E_BASE_URL`, `E2E_CHANNEL` (optionnel), et pour les deux tests qui lisent la base `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans le shell (jamais dans le dépôt).
