# Abonnement « AFLEC Suivi » : fonctionnement, planification et réglages

Document du Prompt 4. La souscription en ligne est **fermée par défaut** (`site_settings.subscriptionEnabled = false`) : la page publique `/{fr,en,mg}/abonnement` présente l'offre et affiche « Souscription bientôt ouverte » ; le formulaire et la route de souscription refusent tout tant que vous n'avez pas ouvert (`/admin/reglages`, bloc « Abonnement AFLEC Suivi »).

## États et transitions (table explicite, appliquée en base et dans `src/lib/subscriptions/machine.ts`)

| État | Sens | Transitions permises |
|---|---|---|
| `en_attente` | première facture émise, rien de payé | paiement confirmé → `active` ; première facture impayée 15 jours après son échéance → `resiliee` ; annulation → `resiliee` |
| `essai` | période d'essai (option, désactivée par défaut) | paiement → `active` ; essai non converti 7 jours après sa fin → `resiliee` ; résiliation en fin de période → `resiliee` |
| `active` | à jour | paiement (renouvellement) → `active` ; facture échue depuis 7 jours → `impayee` ; résiliation en fin de période → `resiliee` |
| `impayee` | facture échue depuis 7 jours | paiement → `active` ; échue depuis 15 jours → `suspendue` ; annulation → `resiliee` |
| `suspendue` | accès aux rapports gelé, données conservées | paiement → `active` (reprise automatique) ; annulation → `resiliee` |
| `resiliee` | terminé | aucune |

Toute autre transition est **refusée** : par la fonction pure `nextStatus` (testée) et par un déclencheur en base (`subscriptions_guard`). `en_attente` est un état ajouté à la spécification (cinq états) : sans lui, un abonnement dont la première facture n'est pas encore payée n'a pas de nom honnête.

## Calendrier de facturation (sans prélèvement automatique)

- **Première facture** émise à la souscription, échéance à J+7 (ou à la fin de l'essai). L'abonnement démarre à la **confirmation** du paiement par l'administrateur, jamais à la déclaration du client.
- **Facture de la période suivante** à **J-7** de la fin de la période en cours (e-mail avec les moyens de paiement). Échéance : la fin de la période en cours.
- **Paiement confirmé** : la période est prolongée. Renouvellement contigu si l'abonnement était à jour ; sinon la nouvelle période repart à la date de la facture ou d'aujourd'hui (jamais d'arrière-paiement qui offrirait des jours gratuits). Période n = ancre + n mois : pas de dérive en fin de mois.
- **Pas de paiement à J+7 après l'échéance** : `impayee` et avis au client. **À J+15** : `suspendue` (rapports gelés, données conservées) et avis. Un paiement « en cours de vérification » suspend ces relances.
- **Reprise automatique** dès qu'un paiement est confirmé.
- **Résiliation** à tout moment, **sans pénalité ni frais cachés** : effective en fin de période payée (`active`, `essai`), immédiate sinon. E-mail de confirmation. Le client peut annuler sa résiliation tant que la période n'est pas terminée.
- **Fuseau** : toutes les dates de calendrier sont celles de Madagascar (UTC+3, sans heure d'été) ; les horodatages sont stockés en UTC.
- **Prix gelé** : le prix d'un abonnement est copié à la souscription. Modifier le prix d'une formule n'affecte que les nouvelles souscriptions et les changements de formule (qui s'appliquent à la période suivante).

## Rapports mensuels et règle des 5 jours

À chaque période accordée, une ligne `subscription_reports` est créée avec une échéance = **plus tardive entre minuit (Madagascar) du début de période et l'instant de confirmation du paiement, + 5 jours** (`DELIVERY_MAX_DAYS`). L'administration (`/admin/abonnements`) liste les rapports à remettre, affiche en rouge ceux qui dépassent les 5 jours, et permet le dépôt direct (stockage privé `reports`, 50 Mo, URL signée de 60 s pour le client). Le client est prévenu par e-mail. Pendant une suspension, la sécurité par ligne masque ses rapports.

## Tâche planifiée (à décider par vous)

La route `/api/cron/subscriptions` fait le passage de facturation : factures J-7, impayés, suspensions, clôtures, e-mails. **Idempotente** : rejouée, elle n'émet pas deux fois la même facture, n'applique pas deux fois la même transition et n'écrit pas deux fois le même e-mail. Elle exige `Authorization: Bearer <CRON_SECRET>` (503 si `CRON_SECRET` n'est pas défini, 401 sinon).

**Rien n'est planifié** : `vercel.json` n'existe pas. Deux options :
1. **Manuelle**, sans configuration : bouton « Lancer la facturation maintenant » dans `/admin/abonnements`.
2. **Planifiée** : définir `CRON_SECRET` dans Vercel (valeur aléatoire que vous générez vous-même ; la même sert à `/api/cron/reminders`), puis créer `vercel.json` à la racine :

```json
{
  "crons": [
    { "path": "/api/cron/subscriptions", "schedule": "0 4 * * *" }
  ]
}
```

`0 4 * * *` = tous les jours à 04:00 UTC, soit **07:00 à Madagascar**. Les offres gratuites de Vercel limitent le nombre de tâches planifiées et leur fréquence (une par jour) : à vérifier selon votre offre. Pour planifier aussi les relances de factures, ajoutez une seconde entrée avec `/api/cron/reminders`.

## Ce que vous devez faire avant d'ouvrir la souscription

1. Faire valider juridiquement les conditions de l'abonnement (version `abo-1`, brouillon) avec les CGV.
2. Relire les textes malagasy (`messages/_review.json`) et les prix de la formule `suivi-mensuel` (150 000 Ar par mois : hypothèse modifiable dans `/admin/abonnements`).
3. Saisir vos numéros mobile money / coordonnées bancaires dans `/admin/reglages` (sinon la page de paiement n'affiche aucune instruction).
4. Vérifier un domaine d'envoi Resend (sans lui, aucun e-mail n'arrive chez un vrai client).
5. Décider de la planification (ci-dessus), puis cocher « Ouvrir la souscription en ligne ».
6. Option « diagnostic offert puis abonnement » : renseigner un nombre de jours d'essai (1 à 30) dans le même bloc de réglages. 0 = pas d'essai (défaut).
