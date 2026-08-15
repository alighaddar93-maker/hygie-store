# Hygie Store — Gestion de stock

Petite application de gestion de stock, pensée pour une **tablette**.
100 % gratuite : pas d'abonnement, pas de compte, pas de serveur en ligne.
Les données sont enregistrées **dans la tablette elle-même** et l'application
fonctionne **sans connexion internet**.

---

## Démarrer sur l'ordinateur

```bash
node server.js
```

Puis ouvrir **http://localhost:4790** dans le navigateur.

## Utiliser sur la tablette

1. La tablette et l'ordinateur doivent être sur **le même Wi-Fi**.
2. Lancer `node server.js` sur l'ordinateur — l'adresse de la tablette
   s'affiche dans la console (ex. `http://192.168.1.12:4790`).
3. Ouvrir cette adresse dans Chrome sur la tablette.
4. Menu `⋮` → **Ajouter à l'écran d'accueil** : l'application s'installe comme
   une vraie app, avec son icône, en plein écran, et fonctionne ensuite même
   Wi-Fi coupé.

> Une fois installée, la tablette n'a plus besoin de l'ordinateur au quotidien.
> L'ordinateur ne sert qu'à la première installation.

---

## Ce que fait l'application

| Écran | Rôle |
|---|---|
| **Tableau de bord** | Valeur du stock, articles à réapprovisionner, recettes du jour, derniers mouvements, et **vos catégories en tuiles cliquables** |
| **Articles** | Catalogue complet : **photo**, nom, **contenance**, code, catégorie, **fournisseur**, prix d'achat, prix de vente, stock, seuil d'alerte. Recherche et filtres (catégorie / fournisseur / stock bas / rupture) |
| **Mouvements** | Entrées et sorties de stock avec motif, historique complet filtrable par type et par période |
| **Ventes** | Caisse tactile : on touche les produits, le ticket se remplit, « Encaisser » décrémente le stock automatiquement |
| **Clients** | Fichier clients : nom, **code**, **téléphone** (lien WhatsApp direct), **compte Instagram** et **compte TikTok** (liens vers les profils), **canal de commande** (WhatsApp, Instagram, TikTok, Facebook, Téléphone, Sur place), note et total acheté |
| **Rapports** | Bilan **mois par mois** : ce qui a été vendu, chiffre d'affaires, coût d'achat, bénéfice et marge, achats par fournisseur, pertes. Export Excel du mois |
| **Réglages** | Nom de la boutique, devise, seuil par défaut, sauvegarde / restauration, export Excel |

Les stocks ne peuvent jamais passer sous zéro : une sortie ou une vente
supérieure au stock disponible est refusée.

### Catégories

Vous créez vos propres rayons (Parfums, Soins, Ménage…) depuis le tableau de
bord, les réglages, ou directement dans la fiche article. Un clic sur une tuile
affiche les articles du rayon. Renommer une catégorie met tous ses articles à
jour ; la supprimer ne supprime **aucun** article (ils passent « sans catégorie »).

### Contenance

Le champ **Contenance** (12 ml, 100 ml, 1 L, 500 g, boîte de 50…) s'affiche
en pastille verte **sous le nom de l'article**. Il permet d'avoir le même
parfum en plusieurs formats comme deux articles distincts, avec chacun son
prix et son stock :

```
Parfum Oud Royal          Parfum Oud Royal
100 ml · Réf. PAR-001     12 ml · Réf. PAR-001S
32 000 FCFA               7 000 FCFA
```

⚠️ Ne pas confondre avec **Unité de comptage du stock** (pcs, flacon, carton) :
la contenance dit ce qu'il y a *dans* un article, l'unité dit *comment vous
comptez* vos quantités.

### Clients

À chaque encaissement, vous renseignez **deux** choses :

1. **Le client** — dans la liste, ou « Client de passage », ou **« + Nouveau
   client… »** pour créer la fiche sans quitter la caisse.
2. **Commandé via** — par où la commande est arrivée *cette fois-là*
   (WhatsApp, Instagram, Facebook, Téléphone, Sur place, Autre).

Le canal se pré-remplit avec l'habitude du client mais reste modifiable : un
même client peut commander par WhatsApp une fois et par Instagram la suivante,
et le rapport affichera bien les deux.

Le nom et le canal apparaissent dans l'historique des ventes, dans le total
acheté par le client, et dans la section **Ventes par client** du rapport
mensuel et du PDF.

Supprimer un client ne supprime **jamais** ses ventes : elles restent dans
l'historique et dans les rapports.

### Dates des opérations

Chaque entrée, sortie et vente porte une **date modifiable**. Par défaut c'est
la date du jour, mais vous pouvez la reculer pour saisir une livraison ou une
vente oubliée : le rapport du bon mois se met à jour automatiquement.

### Prix fournisseur en devise

En plus du prix d'achat en FCFA, chaque article peut porter le **prix payé au
fournisseur dans sa devise** (€, $, AED, FCFA) — utile pour les imports. Il
s'affiche sous le nom du fournisseur dans le catalogue.

⚠️ Aucune conversion automatique n'est faite : c'est une information de
référence. Le **prix d'achat en FCFA** reste ce qui sert aux calculs de
bénéfice, il faut donc le renseigner aussi.

### Rapports mensuels

Choisissez un mois dans la liste : l'application affiche le chiffre d'affaires,
le coût des articles vendus, le **bénéfice et la marge**, la liste détaillée de
ce qui a été vendu (quantité, CA, coût, bénéfice par article), les achats
regroupés par fournisseur et les pertes.

Le coût est **figé au moment de la vente** : changer un prix d'achat aujourd'hui
ne fausse pas les bénéfices des mois passés.

Trois formats de sortie :

| Bouton | Résultat |
|---|---|
| **Excel** | Fichier `.csv` ouvrable dans Excel, pour retravailler les chiffres |
| **PDF** | Télécharge un **vrai fichier `.pdf`**, prêt à envoyer par WhatsApp ou e-mail |
| **Imprimer** | Ouvre ce PDF dans le lecteur de la tablette, où se trouve le bouton Imprimer |

Le PDF est fabriqué par l'application elle-même (`assets/js/pdf.js`, aucune
bibliothèque externe) : format A4, en-tête avec le nom de la boutique et le
mois, les 4 chiffres clés encadrés, le détail des ventes avec ligne TOTAL, les
ventes par client, les achats par fournisseur et les pertes. Sur plusieurs
pages, l'en-tête des tableaux se répète et les pages sont numérotées.

> Pourquoi ne pas utiliser l'impression du navigateur ? Parce que
> `window.print()` ne fait rien dans une application installée sur Android :
> le PDF devait donc être généré par l'application.

### Photos

Chaque article accepte une photo, prise avec la caméra de la tablette ou
choisie dans la galerie. Elle est automatiquement réduite (700 px, ~50 Ko) pour
ne pas saturer la mémoire, et s'affiche en vignette dans le catalogue ainsi que
sur les cartes de la caisse. Un clic sur la vignette l'affiche en grand.

L'espace occupé est indiqué dans **Réglages → Sauvegarde des données**.

---

## ⚠️ Sauvegardes — important

Les données vivent **uniquement dans la tablette**. Si la tablette est perdue,
réinitialisée, ou si l'historique du navigateur est effacé « en profondeur »,
les données disparaissent.

👉 **Réglages → Télécharger une sauvegarde (.json)** une fois par semaine, et
garder le fichier ailleurs (e-mail, clé USB, Google Drive).
Pour récupérer : **Réglages → Restaurer une sauvegarde**.

L'export **.csv** s'ouvre directement dans Excel (accents corrects), pratique
pour un inventaire papier ou un comptable.

---

## Contenu du dossier

```
index.html                  page unique de l'application
assets/css/style.css        design
assets/js/db.js             base de données locale (IndexedDB)
assets/js/app.js            logique métier et affichage
manifest.webmanifest        installation sur l'écran d'accueil
sw.js                       fonctionnement hors connexion
server.js                   petit serveur local (Node, sans dépendance)
assets/icons/logo.jpg       logo officiel Hygie Store (source des icônes)
tools/make-icons.ps1        régénère les icônes depuis le logo :
                            powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
```

Aucune bibliothèque externe, aucun `npm install` : le dossier est autonome.

---

## Pour tester

**Réglages → Charger des produits d'exemple** ajoute 10 produits d'hygiène
pour essayer l'application. **Réglages → Tout effacer** remet à zéro avant la
mise en service réelle.
