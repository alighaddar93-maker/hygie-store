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
| **Tableau de bord** | Nombre de produits, valeur totale du stock, produits à réapprovisionner, recettes du jour, derniers mouvements |
| **Produits** | Catalogue complet : nom, référence, catégorie, prix d'achat, prix de vente, stock, seuil d'alerte. Recherche et filtres (stock bas / rupture) |
| **Mouvements** | Entrées et sorties de stock avec motif, historique complet filtrable par type et par période |
| **Ventes** | Caisse tactile : on touche les produits, le ticket se remplit, « Encaisser » décrémente le stock automatiquement |
| **Réglages** | Nom de la boutique, devise, seuil par défaut, sauvegarde / restauration, export Excel |

Les stocks ne peuvent jamais passer sous zéro : une sortie ou une vente
supérieure au stock disponible est refusée.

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
tools/make-icons.js         régénère les icônes : node tools/make-icons.js
```

Aucune bibliothèque externe, aucun `npm install` : le dossier est autonome.

---

## Pour tester

**Réglages → Charger des produits d'exemple** ajoute 10 produits d'hygiène
pour essayer l'application. **Réglages → Tout effacer** remet à zéro avant la
mise en service réelle.
