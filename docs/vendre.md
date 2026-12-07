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

## 0. Les deux dépôts (une seule fois)

1. Le dépôt public `chamsoudine-dev/control-center-releases` existe (il ne contient qu'un README).
2. Secret `RELEASES_TOKEN` dans **ce** dépôt : jeton GitHub limité à `control-center-releases`,
   permission « Contents : Read and write », avec une expiration (pensez à le renouveler).
   ```powershell
   gh secret set RELEASES_TOKEN --repo chamsoudine-dev/CONTROLE-DES-APPL-ET-LOGI
   ```

## 1. Préparer les licences (une seule fois), AVANT la première version de vente

> ⚠️ Votre propre Control Center demandera, lui aussi, une licence dès qu'il passera à la version de
> vente. Créez la vôtre **avant** de publier cette version.

Dans votre Control Center actuel :

1. **Licences → Révocations → Clé de signature des licences** : cliquez sur « Générer la clé de
   signature » si elle n'existe pas, puis « Télécharger la sauvegarde chiffrée » (à garder hors
   ligne, avec sa phrase de protection). Si vous la perdez, vous ne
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
les variables ci-dessus. Les installateurs sont publiés dans `control-center-releases`.

### Première fois : dans cet ordre

1. **Version 2.7.0, sans protection** : variables `CC_ACTIVATION_*` **non définies**, secret
   `RELEASES_TOKEN` en place. Fusion dans `main`, puis tag `v2.7.0` → la release apparaît dans
   `control-center-releases`.
2. **Installez la 2.7.0 à la main, une seule fois** : votre 2.6.0 cherche ses mises à jour dans
   l'ancien dépôt et ne la verra pas. Téléchargez `Control.Center_2.7.0_x64-setup.exe` depuis
   `control-center-releases` et lancez-le : il remplace la 2.6.0, vos données sont conservées.
3. **Dans la 2.7.0**, faites l'étape 1 (clé de signature + sauvegarde, produit, votre licence),
   puis définissez les variables `CC_ACTIVATION_*`.
4. **Version 2.7.1** (simple changement de numéro de version) : fusion puis tag `v2.7.1`.
5. Dans l'application : **Paramètres → Mises à jour → Mettre à jour**. Elle redémarre en 2.7.1 et
   demande la licence : collez **la vôtre**. Le nouveau circuit de mise à jour est ainsi vérifié.
6. Passez **ce dépôt de code en privé** (Settings → General → Danger Zone → Change visibility). Les
   mises à jour continuent : elles viennent de `control-center-releases`.

Les versions suivantes se mettent à jour toutes seules depuis l'application.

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
