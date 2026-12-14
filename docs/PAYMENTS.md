# Paiements, projets et espace client : état réel

Ce document dit **ce qui fonctionne aujourd'hui** et **ce qui attend des comptes marchands**. Rien n'y est présenté comme opérationnel sans avoir été exercé (voir « Vérifications »).

## 1. Résumé

| Moyen | Identifiant | État | Ce qui manque |
|---|---|---|---|
| Mobile money manuel (MVola, Orange Money, Airtel Money) | `manual_mobile_money` | **Opérationnel**, actif par défaut | Saisir vos numéros et noms de bénéficiaires dans `/admin/reglages` |
| Virement bancaire | `bank_transfer` | **Opérationnel**, désactivé par défaut | Saisir vos coordonnées bancaires et cocher le moyen dans `/admin/reglages` |
| MVola API | `mvola_api` | Squelette, **désactivé** | Compte marchand MVola, clés, URL de rappel, remplacement du schéma de signature provisoire (§5) |
| Orange Money Web Payment | `orange_money_web` | Squelette, **désactivé** | Compte marchand Orange Money, clés, URL de rappel, signature réelle (§5) |
| Carte internationale | `card_international` | Squelette, **désactivé, à ne pas activer sans votre accord** | Choix du prestataire, compte marchand, facturation en euros pour les clients étrangers (§5) |

Tant qu'un fournisseur en ligne n'a pas son secret de signature et son interrupteur, son URL de rappel répond **404** (comme si elle n'existait pas) ; sans secret, **503**. Rien ne peut donc être « confirmé » par un tiers.

## 2. Parcours manuel (opérationnel)

1. Le client reçoit son devis ou passe commande, signe le contrat : une **facture d'acompte** est émise et un **projet** est créé en « En attente de l'acompte » (avec ses lots). Le délai de 5 jours **n'a pas démarré**.
2. Sur la page de son devis, de sa commande ou de son espace client, il voit vos numéros et la **référence de facture à indiquer**, envoie l'argent, puis **déclare** le paiement : moyen, opérateur, référence de la transaction (reçue par SMS), montant, capture d'écran facultative.
3. Le paiement passe en **« En cours de vérification »**. Rien n'est confirmé à ce stade.
4. Dans `/admin/paiements`, vous voyez la déclaration (et la capture, par lien signé de 60 s). Après avoir **vérifié sur votre compte que l'argent est arrivé**, vous cochez la case de vérification (obligatoire) et cliquez « Valider le paiement » (montant modifiable si le client a payé un autre montant), ou vous « Rejetez » avec un motif transmis au client.
5. À la validation :
   - la facture est soldée quand la somme des paiements confirmés atteint son total (paiements partiels acceptés) ;
   - pour une facture d'acompte soldée : `deposit_received_at` est posé, l'horloge démarre à `max(signature, acompte)`, l'échéance du lot 1 est calculée (≤ 5 jours), le projet passe **« En cours »** ;
   - le client reçoit « Acompte reçu » puis « Projet démarré » (avec les dates), et vous êtes prévenu.
6. Chaque lot livré notifie le client ; il peut le **valider** ou **demander une correction** (le lot repasse « à corriger » ; vous redéposez des fichiers et le livrez de nouveau). Quand tous les lots sont validés, le projet passe « Terminé ».

Règles appliquées **dans la base** (pas seulement dans l'interface) :
- une même référence de transaction ne s'enregistre qu'une fois par moyen ; un paiement **rejeté libère** sa référence (index unique partiel, écart documenté) ;
- le montant déclaré ne peut pas dépasser le reste dû ; au plus 3 paiements en attente par facture ;
- confirmer deux fois le même paiement ne change rien (idempotent) ;
- une facture soldée n'accepte plus de déclaration ;
- la pièce jointe est reconnue **sur son contenu** (JPEG, PNG, WebP, PDF), 4 Mo au plus (limite des fonctions Vercel : 4,5 Mo), jamais sur le nom ;
- l'IP du client n'est stockée que hachée ; au plus 10 déclarations par heure et par IP hachée.

## 3. Configuration par le propriétaire

Dans `/admin/reglages` → « Paiements » :
- **Mobile money** : opérateur, numéro, nom du bénéficiaire (jamais écrits dans le code ; illisibles par l'API publique, affichés seulement aux clients qui ont une facture à régler).
- **Virement** : titulaire, banque, IBAN/BIC ou numéro de compte. La référence de facture est affichée comme mention obligatoire.
- **Moyens actifs** : mobile money manuel, virement. Les cases des moyens en ligne sont inactives et le restent.
- **Prévisualisation des e-mails** : cochée, plus aucun e-mail ne part (devis, paiements, relances, newsletter) ; chaque envoi est seulement journalisé (« preview »). Utile pour tester sans prévenir personne.

La commande en ligne (`orderingEnabled`) reste **fermée** tant que vous ne l'ouvrez pas, et tant que les clauses `TODO_CONTENU` des CGV et du contrat n'ont pas été rédigées par un juriste.

## 4. E-mails

| Événement | Destinataire | Langues |
|---|---|---|
| Lien de connexion à l'espace client | client | fr/en/mg |
| Paiement déclaré | vous (si `LEAD_NOTIFY_TO` est défini) | fr |
| Acompte reçu ; projet démarré (dates) | client | fr/en/mg |
| Paiement confirmé (solde restant éventuel) ; paiement non validé (motif) | client | fr/en/mg |
| Lot livré ; correction demandée ; lot validé | client / vous | fr/en/mg ; fr |
| Nouveau message du projet | l'autre partie | fr/en/mg ; fr |
| Rappel de facture échue : J+1, J+7, J+15 (courtois, un seul par niveau) | client | fr/en/mg |
| Récapitulatif quotidien des lots en retard ou à rendre sous 24 h | vous | fr |

- Chaque notification est **journalisée** (`notification_log`) avec une clé unique (type, objet, niveau, destinataire) : rejouer une action ne réécrit pas. Les derniers envois sont visibles en bas de `/admin/paiements`.
- Une adresse `.test`, `.invalid`, `example.*` ou `localhost` n'est **jamais envoyée** (statut « skipped »).
- **Sans domaine Resend vérifié, aucun e-mail n'arrive chez un vrai client** : l'expéditeur de test ne livre qu'à l'adresse du compte Resend.
- Les gabarits malgaches sont des **ébauches à faire relire** (suivi dans `messages/_review.json`).
- Les e-mails commerciaux du Prompt 2 (devis envoyé, contrat signé, commande) passent encore directement par `sendMail` : ils respectent la prévisualisation mais ne sont pas dans `notification_log`.

### Relances planifiées
La route `/api/cron/reminders` envoie les relances et le récapitulatif. Elle exige `Authorization: Bearer <CRON_SECRET>` (503 si `CRON_SECRET` n'est pas défini, 401 sinon). **Aucune planification n'est déclarée dans `vercel.json`** : vous décidez. Deux options :
1. depuis `/admin/paiements`, bouton « Lancer les relances maintenant » (manuel, sans configuration) ;
2. définir `CRON_SECRET` dans Vercel (valeur aléatoire que vous générez vous-même) puis ajouter un `vercel.json` avec un cron quotidien sur `/api/cron/reminders`. Les offres gratuites de Vercel limitent les crons à une exécution par jour (à vérifier selon votre offre).

Une facture dont un paiement est « en cours de vérification » n'est jamais relancée.

## 5. Fournisseurs en ligne : ce que vous devez faire

Le code fournit l'interface commune `PaymentProvider` (`createCheckout`, `verifyWebhook`, `getStatus`), un point d'entrée de rappel unique et les contrôles de sécurité. Les **appels réels aux API des fournisseurs ne sont pas écrits** : ils exigent les spécifications et les clés du compte marchand.

Pour chaque fournisseur :
1. **Ouvrir le compte marchand** (MVola Merchant, Orange Money Web Payment, prestataire de cartes) ; c'est une démarche qui vous engage, que je ne peux pas faire à votre place.
2. Obtenir les **clés** (identifiant, secret, environnement bac à sable puis production). Les saisir **vous-même** dans Vercel (variables d'environnement), jamais dans le dépôt ni dans une conversation.
3. Déclarer chez le fournisseur l'**URL de rappel** : `https://aflec.vercel.app/api/webhooks/payments/<fournisseur>` (`mvola_api`, `orange_money_web`, `card_international`).
4. Définir `PAYMENT_WEBHOOK_SECRET_<FOURNISSEUR>` (ex. `PAYMENT_WEBHOOK_SECRET_MVOLA_API`).
5. **Remplacer le schéma de signature provisoire** par celui du fournisseur. Aujourd'hui le squelette vérifie un HMAC-SHA256 générique (en-tête `x-aflec-signature`, corps brut) : c'est un **gabarit de test, pas le format réel** de MVola ou d'Orange. Le travail est localisé dans `src/lib/payments/provider.ts` (`verifyWebhook` et `createCheckout`).
6. Tester en bac à sable, puis activer l'interrupteur du fournisseur. **Carte internationale** : ne pas activer sans mon feu vert explicite ; facturation en euros pour les clients étrangers (le champ devise existe sur les factures et les paiements).

Garanties déjà en place pour tous les fournisseurs en ligne :
- signature vérifiée sur le **corps brut avant tout traitement** (comparaison à temps constant, échec côté fermé si pas de secret) ;
- **idempotence** par `(fournisseur, event_id)` : un rejeu répond 200 sans rien refaire ; un événement qui a échoué en cours de route est rejouable ;
- le **montant et la devise attendus viennent de la base**, jamais du message : en cas de différence, rien n'est confirmé, le paiement passe « à vérifier » et un humain tranche ;
- chaque événement est journalisé (`webhook_events`, avec son issue : appliqué, ignoré, inconnu, écart, échec) ;
- codes : 404 fournisseur inconnu/désactivé/manuel, 503 pas de secret, 401 signature absente ou fausse, 400 corps mal formé, 413 corps > 64 Ko, 200 appliqué ou doublon, 202 paiement inconnu ou écart, 500 échec (le fournisseur réessaie).

## 6. Espace client

- Adresse : `/{fr|en|mg}/espace` (`noindex`, `no-store`, interdit dans `robots.txt`). Pied de page : « Espace client ».
- **Connexion sans mot de passe** : le client saisit son e-mail ; **si** une fiche client existe, un lien à usage unique lui est envoyé par **notre** gabarit Resend (Supabase n'envoie aucun e-mail d'authentification). La réponse affichée est identique pour toute adresse (on ne révèle pas qui est client). Le lien ouvre une page avec un bouton : **l'ouverture ne consomme rien** (les antivirus de messagerie visitent les liens). Au plus 3 liens par heure et par adresse.
- Le lien porte le type de vérification fourni par Supabase (`signup` pour un compte créé à la volée, `magiclink` pour un compte existant), validé par liste blanche : sans cela, la toute première connexion d'un client échouait (« lien expiré »), défaut trouvé par le test connecté et corrigé.
- Le lien porte le type de vérification fourni par Supabase (`signup` pour un compte créé à la volée, `magiclink` pour un compte existant), validé par liste blanche : sans cela, la toute première connexion d'un client échouait (« lien expiré »), défaut trouvé par le test connecté et corrigé.
- À la première connexion, le compte est rattaché à la fiche client portant la même adresse vérifiée ; un compte ne peut pas s'approprier la fiche d'un autre.
- Contenu : projets, lots avec **compte à rebours calculé par le serveur** (jamais par le navigateur), factures et paiement, livrables téléchargeables par **URL signée de 60 s** (visibles seulement une fois le lot livré), « Valider ce lot » / « Demander une correction », messagerie du projet, devis et contrats en PDF.
- **Isolation** : toutes les lectures passent par la session du client, donc par la RLS ; les écritures du client passent par des fonctions serveur qui revérifient la propriété.

## 7. Administration

`/admin/paiements` (à vérifier, historique, exports CSV des paiements et des factures, relances, derniers e-mails), `/admin/projets` (tableau des échéances : lots en retard en rouge, alerte J-1, dépôt de livrables vers le bucket privé `deliverables` en envoi direct, livraison d'un lot avec notification), `/admin/projets/[id]`, `/admin/clients` et `/admin/clients/[id]`.

## 8. Variables d'environnement

| Variable | Rôle | Obligatoire |
|---|---|---|
| `CRON_SECRET` | Protège `/api/cron/reminders` | Seulement pour planifier les relances |
| `PAYMENT_WEBHOOK_SECRET_MVOLA_API`, `_ORANGE_MONEY_WEB`, `_CARD_INTERNATIONAL` | Signature des rappels | Seulement quand le fournisseur est activé |
| `LEAD_NOTIFY_TO` | Destinataire des alertes internes | Recommandé |
| Variables des Prompts précédents | Supabase, Resend, `NEWSLETTER_SECRET`, `IP_HASH_SALT` | Oui |

## 9. Vérifications réellement faites

- Base (migrations 0008 et 0009, appliquées et enregistrées) : tests SQL transactionnels annulés (`node scripts/db-tests.mjs`, 62 assertions) : parcours manuel complet jusqu'à l'horloge, paiements partiels, idempotence, rejet, refus des montants excessifs, **isolation RLS entre deux clients** (projets, lots, factures, paiements, messages, contrats, fichiers), fichiers invisibles avant livraison, journaux illisibles par un client, réglages de paiement illisibles par un visiteur anonyme.
- Tests unitaires (Vitest) : signature (valide, fausse, absente, tronquée, sans secret), webhook (401, 404, 503, 400, idempotence, écart de montant ou de devise, paiement inconnu, rejet, reprise après échec), pièces jointes, schémas de saisie, échéances à l'heure de Madagascar, niveaux de relance, gabarits dans les 3 langues.
- E2E Playwright contre la base distante (adresses `.test`, tout est supprimé ensuite) : parcours manuel de bout en bout dans le navigateur jusqu'au projet « En cours », rejet, interface en 3 langues, webhook signé (404 désactivé, 401 signature fausse, 202 écart, 200 appliqué, 200 doublon, 413), relances (3 niveaux, une fois chacun, suspendues pendant une vérification, route protégée), refus d'accès (espace, fichiers, administration, exports), connexion neutre sans création de compte.

- **E2E connecté** (`E2E_AUTH=1 node scripts/e2e-local.mjs e2e/payments.spec.ts`, lancé avec votre accord le 2026-12-14 ; trois comptes de connexion factices @example.test créés puis supprimés, vérifié : 0 compte de test, 0 objet de stockage résiduel) : connexion par lien à usage unique de deux clients et d'un administrateur, **isolation entre les deux clients dans le navigateur** (factures, projet, fichiers, messages, y compris par adresse directe), déclaration de paiement depuis l'espace client, **validation dans l'écran d'administration** (refus sans la case de vérification, puis acceptation), projet « En cours » avec compte à rebours, fichier invisible avant livraison puis téléchargé par URL signée (302), invisible pour l'autre client, correction demandée, nouvelle remise, validation, projet « Terminé », messagerie.

**Limites** : ces tests tournent sur un serveur local branché sur la base de production, avec des adresses `.test` : aucun e-mail réel n'a donc été envoyé et le parcours de réception d'un vrai lien par e-mail n'a pas été exercé (il dépend d'un domaine Resend vérifié).- **E2E connecté** (`E2E_AUTH=1 node scripts/e2e-local.mjs e2e/payments.spec.ts`, lancé avec votre accord le 2026-12-14 ; trois comptes de connexion factices @example.test créés puis supprimés, vérifié : 0 compte de test, 0 objet de stockage résiduel) : connexion par lien à usage unique de deux clients et d'un administrateur, **isolation entre les deux clients dans le navigateur** (factures, projet, fichiers, messages, y compris par adresse directe), déclaration de paiement depuis l'espace client, **validation dans l'écran d'administration** (refus sans la case de vérification, puis acceptation), projet « En cours » avec compte à rebours, fichier invisible avant livraison puis téléchargé par URL signée (302), invisible pour l'autre client, correction demandée, nouvelle remise, validation, projet « Terminé », messagerie.

**Limites** : ces tests tournent sur un serveur local branché sur la base de production, avec des adresses `.test` : aucun e-mail réel n'a donc été envoyé et le parcours de réception d'un vrai lien par e-mail n'a pas été exercé (il dépend d'un domaine Resend vérifié).
