# Boutique unifiée : fonctionnement, livraison et réglages

Document du Prompt 5. Une seule vitrine, `/{fr,en,mg}/boutique`, présente trois types d'articles : **forfaits de services** (Prompt 2), **produits numériques** (gabarits, modèles, guides, jeux de données…) et **l'abonnement** (Prompt 4). La vente en ligne reste **fermée par défaut** (`orderingEnabled = false`) : tant que vous ne l'ouvrez pas, les fiches affichent « Demander le tarif » au lieu d'« Ajouter au panier ». Les ressources **gratuites** (contre inscription) fonctionnent sans ouvrir la vente.

## Catalogue et filtres

- La vue SQL `catalog_items` réunit les trois types sans dupliquer les forfaits (le forfait technique « abonnement » en est exclu : la formule `plans` fait foi). Elle ne montre que les articles actifs.
- Filtres par **type** et par **secteur** (un article sans secteur concerne tous les secteurs), **tri** (par type, prix croissant ou décroissant, nom), **recherche** sans accent ni casse. Tout passe par l'URL (`?type=produit&secteur=peche&tri=prix-asc&q=…`) : les résultats se partagent et fonctionnent sans JavaScript.
- Les **prix sont toujours visibles** (réglage `showPrices`, vrai par défaut). Ce sont des hypothèses modifiables ; ils sont stockés en unité mineure (×100, même pour l'Ariary, comme le reste du site).
- Chaque type garde son parcours d'achat : forfait → `/offres/<code>` puis panier ; produit → `/boutique/<code>` ; abonnement → `/abonnement`.

## Produits numériques : données

| Table | Rôle |
|---|---|
| `products` | code (`^[a-z0-9-]{2,60}$`), type `payant` ou `gratuit`, titre et description en 3 langues, secteurs, langues, prix Ariary (entier) et euro, liste des fichiers, `active`. Contraintes en base : un produit payant a un prix, un gratuit n'en a pas, **un produit actif a au moins un fichier**. |
| `cart_products` | produits du panier (même panier que les forfaits). |
| `order_items` (étendue) | une ligne vise **soit** un forfait **soit** un produit (contrainte), un produit n'a pas de délai de 5 jours (`delivery_days` nul). |
| `orders` (étendue) | version des conditions de vente, date d'acceptation, nom du signataire, empreinte de l'IP (jamais l'IP en clair). |
| `download_grants` | droit de téléchargement : commande **ou** inscription, empreinte du jeton, expiration, plafond, compteur, renouvellements. Un seul droit par (commande, produit). |
| `lead_magnet_signups` | inscription à une ressource gratuite : e-mail en minuscules, consentement horodaté, jeton de confirmation à usage unique, date de confirmation, empreinte d'IP. Une inscription par (e-mail, produit). |

Les fichiers vivent dans le bucket **privé** `products` (50 Mo par fichier, aucune politique d'accès : ni lecture publique, ni lecture authentifiée). La liste des fichiers d'un produit (`products.files`) n'est lisible que par le serveur : les droits de colonne sont retirés à l'API publique.

## Parcours

**Ressource gratuite.** Fiche → e-mail + case de consentement (explicite, jamais précochée) → réponse neutre (on ne révèle pas si l'adresse existait) → e-mail de confirmation → un clic sur **un bouton** (le lien n'affiche qu'un bouton : un robot de messagerie qui ouvre le lien ne confirme rien) → le droit de téléchargement est créé une seule fois → page de téléchargement. Jeton de confirmation : 7 jours, usage unique, 10 demandes par heure et par empreinte d'IP, un e-mail toutes les 60 s au plus par adresse. Redemander une ressource déjà confirmée renvoie un lien (renouvelé s'il est expiré ou épuisé, 3 fois au plus).

**Produit payant.** Fiche → panier → `/commande` : pour des produits seuls, **aucun contrat** : coordonnées, nom du signataire et acceptation des conditions de vente (`boutique-1`). La commande crée une facture `kind = 'boutique'` (statut émise) ; le prix est **recalculé par le serveur et contrôlé par la base** (un prix périmé ou falsifié est refusé). Le client règle comme au Prompt 3 (paiement manuel déclaré puis validé, ou webhook). **Livraison au paiement confirmé** : droits créés, e-mail des liens envoyé une seule fois, alerte administrateur. La page de suivi `/commande/<jeton>` et « Mes achats » de l'espace client redonnent les fichiers.

**Panier mixte.** Un forfait et un produit dans le même panier donnent **une seule facture** : acompte du forfait + produit en totalité. Le contrat ne couvre que le forfait. Chaque ligne suit sa propre livraison : le produit est livré dès le paiement, le délai de 5 jours du forfait démarre à la réception de l'acompte. La facture de solde ne porte que les forfaits.

## Sécurité des téléchargements

- **Un seul chemin vers un fichier** : la fonction SQL `consume_download`. Elle vérifie le jeton (s'il est fourni), l'expiration, le plafond de téléchargements, et que la commande est **réglée** (ou l'inscription confirmée), puis compte le téléchargement et rend le chemin. Le serveur délivre alors une **URL signée de 60 secondes** (`Cache-Control: private, no-store`). Aucune URL publique n'existe.
- **Un droit = 30 jours et 5 téléchargements par fichier.** Passé ce délai ou ce plafond : lien refusé, page explicative. Les refus (mauvais jeton, fichier hors liste) ne consomment rien.
- **Renouvellement** (commandes seulement) : le titulaire du lien obtient un nouveau lien de 30 jours, compteur remis à zéro, **3 fois au plus**, ensuite il doit nous contacter. Une commande non réglée ne peut rien renouveler.
- **Isolation** : le jeton d'un droit est dérivé de son identifiant par HMAC (secret `NEWSLETTER_SECRET`) ; la base ne garde que son empreinte sha256. Le lien d'un acheteur n'ouvre jamais le fichier d'un autre ; « Mes achats » lit les droits avec la sécurité par ligne, qui ne rend que les achats du client connecté.
- **Idempotence** : rejouer un webhook, valider deux fois, recharger la page de suivi ne crée jamais un second droit ni un second e-mail (contrainte d'unicité, création tolérante aux doublons, e-mail journalisé une fois).
- Pages de téléchargement et de confirmation : `noindex`, `no-referrer`, interdites aux robots (`robots.txt`).

## Administration (`/admin/boutique`)

Liste des produits avec **ventes** (commandes réglées et montant), **téléchargements**, **inscriptions** (confirmées / total) ; création et modification (titre et description en 3 langues, type, secteurs, langues, prix Ariary et euro, mise en vente) ; **dépôt de fichiers** par téléversement direct vers le stockage privé (jeton signé à usage unique, 50 Mo, 20 fichiers au plus) ; **aperçu** d'un fichier par URL signée de 60 s ; retrait d'un fichier avec case de confirmation (le dernier fichier d'un produit en vente ne se retire pas). **Export CSV des inscrits** (`/admin/exports/inscriptions` : e-mail, produit, langue, consentement, date du consentement, date de confirmation), réservé à l'administrateur. Le code (slug) d'un produit ne change plus après création : il fait partie des liens.

## Contenus à fournir (marqués `[À COMPLÉTER]` / `TODO_CONTENU`)

- **Politique de remboursement** et **licence d'usage** des produits numériques (fiche produit, questions fréquentes, case d'acceptation à la commande) : à rédiger avec un juriste. Les conditions `boutique-1` sont un squelette.
- **Régime fiscal** des prix (« taxes comprises le cas échéant »).
- **Vos vrais produits** : aucun faux produit n'est livré. La base contient un seul produit de démonstration masqué (`produit-demonstration`, gratuit, inactif) : modifiez-le ou créez les vôtres, ajoutez un fichier, cochez « En vente ».
- Aperçu du produit (image de couverture) : emplacement prévu, texte « [À COMPLÉTER : aperçu du produit] ».

## Limites connues de cette version

- **Filigrane PDF au nom de l'acheteur** : non fait (option du cahier des charges). Les plafonds, l'expiration et le suivi des téléchargements limitent la diffusion, mais ne l'empêchent pas.
- **Limitation de débit des téléchargements** : assurée par le plafond, l'expiration et le nombre de renouvellements, sans limiteur par requête.
- Les abonnements apparaissent dans le catalogue mais s'achètent par leur propre parcours (`/abonnement/souscrire`), pas dans le panier mixte.
- Image de couverture et aperçu des produits : pas encore branchés.

## Tests

- `scripts/db-tests/shop.sql` : 78 assertions SQL transactionnelles annulées (contraintes de produit, commande de produits, idempotence, prix périmé, produit masqué, gratuit ou en double refusés, paiement, jeton, expiration, plafond, renouvellements, commande non réglée, double consentement, panier mixte et facture unique, solde sur les forfaits seuls, sécurité par ligne, droits de colonne, fonctions réservées au serveur). Lancement : `node scripts/db-tests.mjs`.
- `tests/shop.test.ts` : 17 tests Vitest (prix, fichiers, droits, formulaires, filtres, tri, recherche).
- `e2e/shop.spec.ts` : 6 parcours contre la base distante via un serveur local (`node scripts/e2e-local.mjs e2e/shop.spec.ts`), plus un groupe connecté (« Mes achats », administration, export) ignoré sans `E2E_AUTH=1` car il crée des comptes de connexion factices (exécuté avec succès le 2026-12-16 après accord du propriétaire).
