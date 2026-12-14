# AFLEC : état d'avancement

Dernière mise à jour : 2026-12-11. Prompts A, 1, 2 et 3 terminés côté code. Le Prompt 3 (paiements manuels, projets, espace client) est fusionné dans `main` (57c7c31) et déployé : voir « Prompt 3 » ci-dessous pour ce qui est vérifié et ce qui ne l'est pas, et `docs/PAYMENTS.md` pour le détail des paiements. Prochaine étape : Prompt 4 (abonnement AFLEC Suivi), après votre accord.

## En ligne et vérifié (requêtes réelles sur https://aflec.vercel.app, 2026-12-09)
- 13 pages en `fr`, `en` et `mg` : accueil, offres + fiche, méthode, secteurs, réalisations, ressources, FAQ, à propos, contact, mentions légales, confidentialité, CGV : toutes 200. Pages de newsletter (confirmation, désinscription) 200 ; `sitemap.xml`, `robots.txt`, flux RSS `/{fr,en,mg}/ressources/rss.xml` 200 ; page inconnue 404.
- Détection de langue : `Accept-Language` mg → `/mg`, en → `/en`, de ou absent → `/fr` (redirection 307).
- Admin : `/admin`, `/admin/ressources`, `/admin/newsletter`, `/admin/reglages` redirigent vers la connexion (307). API de désinscription un clic : GET refusé (405), POST avec fausse signature refusé (400).
- Tests de bout en bout Playwright exécutés contre la production (5 réussis) : formulaire de contact en `mg` (ligne `leads` avec `locale = mg`, puis supprimée), inscription newsletter (ligne en attente de confirmation, seule l'empreinte du jeton stockée, faux jeton refusé, ligne supprimée), parcours des 13 pages dans les 3 langues sans clé manquante, menu mobile au clavier. Aucune ligne de test ne reste en base.
- CI GitHub verte sur `main` : lint, types, `i18n:check`, 46 tests Vitest, build. La migration automatique est ignorée tant que les secrets GitHub sont absents.
- Base Supabase : migrations 0001 à 0004 appliquées et enregistrées. RLS sur les 7 tables du Prompt 1 (`leads`, `admins`, `services`, `site_settings`, `posts`, `newsletter_subscribers`, `newsletter_campaigns`) ; migrations 0005 à 0007 du Prompt 2 appliquées ensuite (voir plus bas).
- Lighthouse mobile (production, machine chargée donc variable) : accessibilité, bonnes pratiques et SEO à 100 partout. Performance : contact 88 à 98 (médiane environ 92), accueil 82 à 91 (médiane environ 85). Le poids JavaScript est inchangé depuis la mesure de Prompt A (176 puis 178 Ko) ; l'écart vient du temps de blocage, très variable d'une mesure à l'autre. **Objectif ≥ 90 sur l'accueil non confirmé** : à remesurer avec PageSpeed Insights.

## Prompt 3 : paiements, projets, espace client

### Construit
- **Base** (migrations 0008 et 0009, appliquées à la base distante et enregistrées ; **la prochaine est la 0010**) : `payments`, `webhook_events`, `projects`, `deliverable_lots`, `deliverable_files`, `messages`, `notification_log`, buckets privés `deliverables` (50 Mo) et `payment-proofs` (5 Mo). RLS sur chaque table (le client ne voit que ses lignes, l'administrateur tout) ; journaux et événements de webhook illisibles par un client ; coordonnées de paiement illisibles par l'API publique ; fichiers d'un lot invisibles tant que le lot n'est pas livré. Fonctions réservées au serveur : `declare_payment`, `confirm_payment`, `reject_payment`, `validate_lot`, `request_lot_correction`, `redeliver_lot`, `link_client_to_user`, `ensure_project`. Le projet et ses lots naissent à la signature du contrat ; l'horloge des 5 jours reste dans `contract_lots` (une seule source de vérité).
- **Paiement** : interface `PaymentProvider` (`createCheckout`, `verifyWebhook`, `getStatus`) et adaptateurs interchangeables. **Opérationnels : mobile money manuel et virement bancaire.** Squelettes désactivés : `mvola_api`, `orange_money_web`, `card_international` (voir `docs/PAYMENTS.md` pour les démarches du propriétaire). Webhook : signature, idempotence par `event_id`, journal, montant lu en base, échec côté fermé.
- **Espace client** `/{fr,en,mg}/espace` : connexion sans mot de passe (lien à usage unique envoyé par notre gabarit Resend ; bouton de confirmation pour résister aux antivirus de messagerie ; réponse identique pour toute adresse), projets, lots avec compte à rebours calculé par le serveur, factures et paiement, livrables par URL signée de 60 s, validation / demande de correction, messagerie, devis et contrats en PDF. Session renouvelée par le proxy.
- **Administration** : `/admin/paiements` (validation avec case de vérification obligatoire, rejet motivé, historique, exports CSV, relances, journal des e-mails), `/admin/projets` (échéances, lots en retard en rouge, alerte J-1, dépôt de livrables en envoi direct vers le bucket privé, livraison), `/admin/clients`, réglages de paiement dans `/admin/reglages` (numéros et bénéficiaires, coordonnées bancaires, moyens actifs, **prévisualisation des e-mails**).
- **E-mails** fr/en/mg (malagasy = ébauches à relire) : acompte reçu, projet démarré (avec les dates), paiement confirmé ou non validé, lot livré, correction, message, rappels de facture J+1 / J+7 / J+15 (courtois), récapitulatif des échéances. Journalisés une fois chacun ; jamais envoyés vers une adresse de test. Tâche `/api/cron/reminders` protégée par `CRON_SECRET`, **non planifiée** (bouton manuel dans `/admin/paiements`).

### Vérifié (preuves réelles)
- `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` (607 clés par langue), Vitest (119 tests dont 34 nouveaux), SQL transactionnel annulé (`node scripts/db-tests.mjs`, 62 assertions, aucune ligne résiduelle), E2E `e2e/payments.spec.ts` (7 réussis contre la base distante) : parcours manuel dans le navigateur jusqu'au projet « En cours » (fichier déguisé refusé, montant excessif refusé, référence en double refusée, saisies conservées après erreur), rejet, interface en 3 langues, webhook signé (404 / 401 / 202 / 200 / doublon / 413), relances, refus d'accès, connexion neutre. Les tests de régression du Prompt 2 et du Prompt 1 sont rejoués.
- Un défaut trouvé par les E2E et corrigé : la liste « Opérateur » se vidait après une erreur de saisie.
- **Mise en ligne : fusionné dans `main` (57c7c31) et déployé le 2026-12-14** ; CI verte sur la branche (4bcaf54) et sur `main` (lint, types, `i18n:check`, tests, build). Vérifié par requêtes réelles sur https://aflec.vercel.app : `/fr|en|mg/espace/connexion` 200 ; `/fr/espace` 307 vers la connexion ; callback à jeton bidon : page à bouton (200), lien mal formé : 307 ; en-têtes de la connexion `Cache-Control: private, no-cache, no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` ; `robots.txt` interdit `/*/espace` ; webhooks `mvola_api` (POST et GET) et fournisseur inconnu : 404 (désactivés) ; `/api/cron/reminders` : 503 (`CRON_SECRET` non défini, donc rien ne s'exécute) ; `/api/espace/files` et `/api/espace/documents` sans session : 404 ; `/admin/paiements`, `/admin/projets`, `/admin/clients` : 307 vers la connexion ; exports CSV, preuves de paiement et fichiers de projet sans connexion : 404 ; pages publiques existantes toujours en 200 dans les 3 langues. Base de production : 0 ligne de test (clients, commandes, factures, paiements, projets, journaux, webhooks, comptes `@example.test`, objets de stockage), `orderingEnabled = false`, seul le mobile money manuel est actif, aucun numéro de paiement saisi (la page de paiement affiche « les instructions vous seront communiquées » tant que vous n'avez rien saisi).

### Non vérifié
- **Parcours avec connexion réelle** (espace client connecté, isolation entre deux clients dans le navigateur, validation d'un paiement dans l'écran d'administration, livraison, correction, validation, messagerie) : test écrit (`E2E_AUTH=1`) mais **non lancé** : il crée des comptes de connexion factices chez Supabase Auth, ce qui demande votre accord. Les fonctions serveur correspondantes et la RLS sont, elles, testées (SQL et E2E sans connexion).
- Aucun e-mail réel envoyé ; dépend de la vérification d'un domaine Resend. Aucun fournisseur de paiement en ligne n'a été appelé (aucun compte marchand).
- Planification des relances : non déclarée dans `vercel.json`.

### Écarts avec la spécification (décisions, à valider)
- L'unicité d'un paiement est un **index unique partiel** `(moyen, référence) where statut <> 'rejeté'` (et non un unique simple) : un paiement rejeté doit pouvoir être redéclaré avec la même référence.
- Les squelettes en ligne vérifient une signature **HMAC-SHA256 générique provisoire**, à remplacer par le schéma réel du fournisseur dès l'ouverture du compte marchand.
- Preuve de paiement limitée à **4 Mo** (limite de 4,5 Mo des fonctions Vercel) ; les livrables, eux, sont envoyés directement au stockage (50 Mo).
- Le lien de connexion est produit par l'API d'administration de Supabase et envoyé par Resend (pas par le service d'e-mail de Supabase) ; il n'est généré que pour une adresse qui correspond à une fiche client.
- Les e-mails commerciaux du Prompt 2 (devis, contrat, commande) ne sont pas dans `notification_log` (seule la prévisualisation s'y applique).

## Prompt 2 : clients, devis, contrats, factures, panier et commande directe

### Construit
- **Base** (migrations 0005 à 0007, appliquées à la base distante et enregistrées ; **la prochaine est la 0008**) : `profiles`, `clients`, `doc_counters`, `quotes`, `quote_items`, `orders`, `order_items`, `order_inputs`, `carts`, `cart_items`, `contracts`, `contract_lots`, `invoices`, `invoice_lines`, `documents`, `audit_log`, bucket privé `documents`. RLS sur chaque table (le client ne voit que ses lignes via `owns_client`, l'administrateur tout). Les fonctions sensibles (`accept_quote`, `sign_contract`, `create_order`, `mark_deposit_received`, `mark_lot_delivered`, `issue_balance_invoice`, `mark_invoice_paid`, `next_doc_number`, `expire_quotes`) ne sont appelables que par le serveur (`service_role`).
- **Règle des 5 jours en base** : contrainte `delivery_days between 1 and 5` sur chaque ligne et chaque lot (6 jours est refusé par PostgreSQL, sans contournement). L'horloge démarre à `max(signature, acompte reçu)` ; le lot suivant démarre à la livraison validée du précédent.
- **Numérotation sans trou** DEV/FAC/CMD-AAAA-NNNN (année de Madagascar), transactionnelle : une transaction annulée ne consomme aucun numéro.
- **Immutabilité** : un devis envoyé, un contrat signé et une facture émise ne se modifient plus (triggers, y compris pour le serveur). Signature électronique **simple** : nom saisi, case cochée, horodatage et empreinte SHA-256 du contenu calculés par la base ; l'IP n'est stockée que hachée. Ce n'est pas une signature qualifiée et le contrat le dit.
- **Admin (français)** : `/admin/devis` (liste), `/admin/devis/nouveau` (depuis une demande ou libre), `/admin/devis/[id]` (formulaire lignes et lots, aperçu PDF, envoi réel avec case de confirmation, renvoi avec nouveau lien, historique), `/admin/contrats` et `/admin/contrats/[id]` (confirmer l'acompte, marquer un lot livré, émettre le solde, marquer une facture payée, cadrage du client, historique). Lien « Créer un devis » sur chaque demande.
- **Côté client (fr/en/mg, `noindex`, `no-referrer`, `no-store`)** : `/{locale}/devis/[jeton]` (consulter, accepter, refuser avec motif, PDF), `.../contrat` (lire, signer), `/{locale}/panier`, `/{locale}/commande` (récapitulatif, dates limites estimées, cadrage, signature), `/{locale}/commande/[jeton]` (suivi, calendrier des lots, PDF). Le jeton n'est jamais stocké, seulement son empreinte ; un lien renvoyé invalide l'ancien.
- **Commande directe** : les prix, délais et quantités sont recalculés côté serveur depuis la table `services` ; le total affiché doit correspondre sinon « les prix ont changé » ; clé d'idempotence (double validation = une seule commande, même lien) ; limite de 5 commandes par heure et par IP hachée ; le formulaire n'est pas vidé en cas d'erreur.
- **PDF** (devis, contrat signé avec empreintes, facture) en français, anglais et malagasy, générés par `@react-pdf/renderer`, rangés dans le bucket privé, servis par URL signée de 60 secondes. Les e-mails et les PDF partent après la réponse (`after()`).
- **Sécurité des e-mails de test** : une adresse `.test`, `.invalid`, `example.*` ou `localhost` n'est jamais envoyée.
- Offres commandables au panier : Diagnostic Data, Tableau de bord, Site Impact (un lot de 5 jours). Pack MEAL et Étude passent par devis (livraison par lots).
- Libellés de délai du site alignés avec le contrat : « 5 jours maximum à compter de la signature du contrat **et de la réception de l'acompte** ».

### Vérifié (preuves réelles)
- 85 tests Vitest (dont 32 sur le module commercial pur et 6 de génération PDF dans les 3 langues), `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` (488 clés par langue), `pnpm build` : tous verts.
- Tests SQL transactionnels (`supabase/tests/0005_commercial.test.sql`, annulés à la fin) : numérotation, 5 jours (6 et 0 refusés), acceptation, expiration, total incohérent, immutabilité, signature vérifiable, acompte → horloge, chaînage des lots, solde, audit, `create_order` (prix recalculés, idempotence, quantité 99, prix périmé), **isolation RLS entre deux utilisateurs**.
- Concurrence : 40 appels parallèles à `next_doc_number` → 40 numéros distincts et consécutifs (`scripts/test-numbering-concurrency.mjs`).
- E2E Playwright (`node scripts/e2e-local.mjs e2e/commercial.spec.ts`, serveur local contre la base distante, 6 tests réussis) : devis → acceptation → signature → facture d'acompte → horloge, avec téléchargement réel des trois PDF (302 puis `%PDF-`) ; refus, expiration, lien invalide ; règle des 5 jours ; administration refusée sans connexion (redirection, 401) ; commande directe complète avec **prix falsifié dans le navigateur refusé par le serveur** ; idempotence. Le runner efface ensuite toutes les lignes de test et remet les compteurs à zéro : la première vraie facture portera le numéro FAC-AAAA-0001.
- Contrôle visuel des PDF (devis fr, contrat mg, facture mg) et des pages publiques (bureau et mobile).

### Non vérifié (à tester par le propriétaire, connecté en admin)
- **Les écrans d'administration commerciaux** (formulaire de devis, envoi, confirmation d'acompte, livraison d'un lot, solde) sont écrits, typés et compilés, mais **jamais exercés dans une session admin** (connexion par lien magique). Leurs fonctions serveur sont couvertes par les tests de base et les E2E ; seule l'interface ne l'est pas.
- Aucun e-mail réel de devis, de contrat ou de commande n'a été envoyé (adresses de test) : la livraison réelle dépend de la vérification d'un domaine Resend.
- Mise en ligne : **fusionné dans `main` (aecf965) et déployé le 2026-12-11** ; CI verte sur la branche (f248307) et sur `main`. Vérifié par requêtes réelles sur https://aflec.vercel.app : `/fr|en|mg/panier`, `/commande`, `/devis/<jeton>`, `/devis/<jeton>/contrat`, `/commande/<jeton>` : 200 (jeton inconnu : message « lien invalide », pas de fuite) ; panier fermé (« Commande en ligne bientôt disponible », pas de bouton Commander) ; `/admin/devis`, `/admin/devis/nouveau`, `/admin/contrats` : 307 vers la connexion ; `/admin/documents/...` : 401 ; `/api/documents/devis/<jeton inconnu>/devis` : 404 ; en-têtes des liens personnels `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex` ; `robots.txt` interdit `/*/devis/`, `/*/commande`, `/*/panier` ; parcours des pages en 3 langues (smoke Playwright sur la production) : 4 réussis. Aucune ligne de test en base (tables commerciales vides, compteurs à zéro).

### Écarts avec la spécification (décisions, à valider)
- **La commande en ligne est fermée par défaut** (`orderingEnabled = false` dans les réglages) : les CGV et le gabarit de contrat contiennent encore des clauses `TODO_CONTENU`, et le paiement arrive au Prompt 3. Rien ne peut être commandé tant que le propriétaire n'a pas coché « Commande en ligne » dans `/admin/reglages`.
- Gabarit de contrat : clauses 4 à 8 (obligations du client, propriété intellectuelle, confidentialité, responsabilité, droit applicable) en `[TODO_CONTENU]`, signalées sur la page de signature, dans le PDF et dans l'admin. **À faire rédiger par un juriste avant tout vrai client.** La version du gabarit (`gabarit-2026-12-TODO_CONTENU`) est enregistrée dans chaque contrat.
- Dépôt de fichiers dans le cadrage de commande : remplacé par un champ « lien https vers vos données » ; le dépôt direct arrive avec l'espace client (Prompt 3).
- Pas de création automatique de compte client ni de lien magique (**réalisé au Prompt 3**). Le suivi se fait par le lien personnel.
- L'acompte est confirmé **à la main** par l'administrateur (aucun paiement en ligne ; le Prompt 3 ajoute la déclaration par le client et la validation dans `/admin/paiements`) ; l'horloge ne démarre qu'à cette confirmation.
- Pas de page « clients » dans l'admin au Prompt 2 (ajoutée au Prompt 3) : les clients sont créés à la volée avec le devis ou la commande (dédoublonnés par e-mail).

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
Paiements, espace client, abonnement, boutique unifiée (Prompts 3 à 5) ; rendez-vous, diagnostic, pilotage, CSP stricte, conformité et mise en production (Prompts 6 et 7). Image de couverture des articles (`cover_path` prévu en base, pas encore branché).

## Variables d'environnement
Dans Vercel (production et preview) : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, `LEAD_NOTIFY_TO`, `IP_HASH_SALT`, **`NEWSLETTER_SECRET`** (signe les liens de désinscription, et depuis le Prompt 2 dérive le lien de suivi de commande ; sans lui, l'envoi de newsletter et la commande sont refusés ; ne pas le changer en production sans prévenir : les liens de suivi déjà envoyés cesseraient de fonctionner). Optionnelles : `NEXT_PUBLIC_SITE_URL` (sinon déduite de Vercel), `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`.
Tests E2E commerciaux : `node scripts/e2e-local.mjs e2e/commercial.spec.ts` (lit la clé `service_role` à la volée via la CLI Supabase connectée, démarre le serveur local, nettoie la base ensuite ; Edge est utilisé par défaut, `E2E_CHANNEL` pour changer).
Autres tests E2E : `E2E_BASE_URL`, `E2E_CHANNEL` (optionnel), et pour les deux tests qui lisent la base `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans le shell (jamais dans le dépôt).
