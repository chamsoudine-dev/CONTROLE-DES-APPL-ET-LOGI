# Vendre Control Center

Ce guide s'adresse au vendeur (vous). L'acheteur, lui, suit `docs/guide-acheteur.md`.

## Principe

- **Code** : dans ce dépôt, privé.
- **Installateurs et mises à jour** : dans le dépôt **public** `control-center-releases`. Les
  clients téléchargent sans compte GitHub, et leurs mises à jour arrivent de là.
- **Protection** : chaque version de vente embarque votre **clé publique de licence** et
  l'**identifiant du produit « Control Center »**. Sans clé de licence signée par vous pour ce
  produit, l'application ne s'ouvre pas. La vérification se fait hors ligne.
- **Les clés de licence** se créent dans votre propre Control Center (page **Licences**) et se
  livrent à l'acheteur après paiement (Chariow ou autre).

## 1. Préparer les licences (une seule fois), AVANT la première version de vente

> ⚠️ Votre propre Control Center demandera, lui aussi, une licence dès qu'il passera à la version de
> vente. Créez la vôtre **avant** de publier cette version.

Dans votre Control Center actuel :

1. **Licences → Révocations** : si ce n'est pas fait, générez la **clé de signature des licences**,
   puis **sauvegardez-la** (sauvegarde chiffrée, à garder hors ligne). Si vous la perdez, vous ne
   pourrez plus émettre de licences valides pour les versions déjà vendues.
2. **Licences → Produits → Nouveau produit** : nom `Control Center`, type « à vie » ou
   « abonnement » (avec la durée), prix. Cliquez sur la ligne **ID** du produit pour copier son
   identifiant.
3. **Licences → Clients** : créez-vous comme client, puis **Licences → Nouvelle licence** pour le
   produit Control Center. **Copiez la clé** (elle commence par `v4.public.`) et gardez-la : c'est
   votre licence.
4. **Licences → Révocations** : copiez la valeur de « Clés publiques à embarquer » (commence par
   `k4.public.`).

Puis, dans PowerShell :

```powershell
gh variable set CC_ACTIVATION_PUBKEYS --repo chamsoudine-dev/CONTROLE-DES-APPL-ET-LOGI --body "k4.public.…"
gh variable set CC_ACTIVATION_PRODUCT_ID --repo chamsoudine-dev/CONTROLE-DES-APPL-ET-LOGI --body "identifiant-du-produit"
```

Pour pouvoir **révoquer** une clé (remboursement, clé partagée publiquement) : dans **Licences →
Révocations**, configurez le dépôt de révocation, puis copiez l'« URL à configurer dans vos
applications » :

```powershell
gh variable set CC_ACTIVATION_REVOCATION_URL --repo chamsoudine-dev/CONTROLE-DES-APPL-ET-LOGI --body "https://raw.githubusercontent.com/…"
```

Ces valeurs ne sont pas secrètes : elles permettent seulement de *vérifier* une licence.

## 2. Publier une version de vente

Comme d'habitude : fusion dans `main` puis tag `vX.Y.Z`. La construction embarque automatiquement
les deux variables ci-dessus. Les installateurs sont publiés dans `control-center-releases`.

À la première version de vente, votre application vous demandera votre licence (étape 1.3).

## 3. Mettre en vente (ex. Chariow)

Fiche produit :
- **Titre** : Control Center — tableau de bord local pour vos applications, clés API et déploiements.
- **Livrables** : le lien `https://github.com/chamsoudine-dev/control-center-releases/releases/latest`,
  le guide acheteur (`docs/guide-acheteur.md`, en PDF par exemple) et la **clé de licence**.
- **Arguments** : tout reste chiffré sur l'ordinateur du client ; GitHub, Vercel, Supabase,
  Netlify, Cloudflare, Firebase, Cloudinary ; mises à jour signées ; Windows, macOS, Linux, Android.

Livraison de la clé, selon ce que permet la plateforme (à vérifier auprès de Chariow) :
1. **Liste de clés chargée à l'avance**, une par acheteur : créez un lot de licences (client
   « Chariow 001 », « Chariow 002 »…), exportez-les (Licences → Exporter CSV) et chargez la
   colonne des clés.
2. **Webhook ou API de vente** : on pourra brancher une génération automatique.
3. **À défaut, à la main** : à chaque vente, créez le client et sa licence, puis envoyez la clé par
   e-mail ou WhatsApp. Comptez une minute.

## 4. Après-vente

- **Changement d'ordinateur** : le client retire la licence de l'ancien (Paramètres → Mises à
  jour), puis l'active sur le nouveau.
- **Remboursement, fraude, partage public d'une clé** : révoquez la licence (Licences →
  Révoquer), puis **publiez la liste** (Licences → Révocations → Publier). L'application du client
  la télécharge à son prochain démarrage et cesse de fonctionner avec cette clé.
- **Abonnement** : prolongez la licence (Licences → Prolonger) et renvoyez la nouvelle clé.

## 5. À prévoir pour un produit payant

- **Signature des installateurs** : sans certificat, Windows affiche un avertissement. Coûts et
  démarches : `docs/distribution.md`.
- **Textes légaux** : complétez `LICENSE` (contrat de licence) et vos conditions de vente,
  idéalement avec un professionnel du droit.
- **Support** : une adresse e-mail dédiée, indiquée dans `LICENSE` et sur la page de vente.
