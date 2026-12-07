# Distribution, signature et mises à jour

## Dépôts : code privé, distribution publique

- **Ce dépôt** (code, workflows, secrets) : peut être **privé**.
- **`chamsoudine-dev/control-center-releases`** (public) : reçoit les installateurs, `latest.json`
  et la pré-release `frontend-latest`. C'est là que les applications installées cherchent leurs
  mises à jour (`tauri.conf.json` → `plugins.updater.endpoints`, `frontend_ota.rs` → `MANIFEST_URL`).
- Secret **`RELEASES_TOKEN`** : jeton GitHub limité à `control-center-releases`, permission
  « Contents : Read and write ». Sans lui, `release.yml` s'arrête avec un message clair et
  `frontend-ota.yml` ne publie rien.
- Aucune archive du code source n'est publiée.

## Publier une version

```bash
# 1. Mettre à jour la version (app/package.json, app/src-tauri/tauri.conf.json, Cargo.toml) et CHANGELOG.md
# 2. Taguer et pousser
git tag v1.0.1 && git push origin v1.0.1
```

Le workflow `.github/workflows/release.yml` :

| Job | Runner | Produit |
|-----|--------|---------|
| create-release | ubuntu | brouillon de release + `control-center-vX.Y.Z-source.zip` |
| desktop / Linux | ubuntu-22.04 | `.AppImage`, `.deb` |
| desktop / Windows | windows-latest | `.msi`, `-setup.exe` (NSIS) |
| desktop / macOS | macos-latest | `.dmg` universel (Intel + Apple Silicon) |
| android | ubuntu-22.04 | `.apk` signé |
| ios | macos-latest | activé si la variable `IOS_ENABLED=true` |
| publish | ubuntu | passe la release en « publiée » |

`latest.json` (manifeste du plugin updater) est joint automatiquement par `tauri-action`.

## Mises à jour signées (obligatoire)

1. Générer la paire de clés **une fois**, hors du dépôt :
   ```bash
   cd app && npx tauri signer generate -w ~/.tauri/control-center.key
   ```
2. GitHub → Settings → Secrets and variables → Actions :
   - secret `TAURI_SIGNING_PRIVATE_KEY` = contenu de `control-center.key`
   - secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = son mot de passe
   - **variable** `TAURI_UPDATER_PUBKEY` = contenu de `control-center.key.pub`
3. La CI injecte la clé publique dans `tauri.conf.json` au moment du build : elle n'est jamais
   éditée à la main et la clé privée ne quitte jamais les secrets GitHub.

Garanties (plugin `tauri-plugin-updater`) :
- l'artefact téléchargé doit porter une signature minisign valide pour la clé embarquée, sinon
  l'installation est refusée ;
- `requireSignedVersion: true` : la version annoncée doit être celle signée (anti-rétrogradation) ;
- aucun drapeau `dangerous*` (transport HTTP, certificat invalide) n'est activé — vérifié par le
  test `updater_is_safe`.

Sans clé configurée, la CI produit quand même les installateurs, mais aucune mise à jour ne pourra
être installée (comportement sûr par défaut : `pubkey` vide ⇒ refus).

### Tester la mise à jour v1.0.0 → v1.0.1
1. Publier `v1.0.0` avec les secrets ci-dessus, installer l'application.
2. Publier `v1.0.1`.
3. Dans l'app : Paramètres → Mises à jour → Vérifier → « Mettre à jour » → redémarrage sur 1.0.1.
4. Contre-test : remplacer un artefact de la release par un fichier modifié → l'installation est refusée.

## Mise à jour instantanée de l'interface (sans nouvelle release)

Les modifications de l'**interface** (`app/src`, `app/index.html`, styles…) n'exigent plus de
release : il suffit de pousser sur `main`.

1. `.github/workflows/frontend-ota.yml` vérifie (lint, types, tests), construit l'interface, y ajoute
   `cc-frontend.json` (build = date du commit, commit, version, empreinte native), l'archive en
   `frontend-<build>.tar.gz`, la signe avec `TAURI_SIGNING_PRIVATE_KEY` et publie l'archive puis
   `frontend.json` dans la pré-release **`frontend-latest`** (ne pas la supprimer).
2. Dans l'application (Paramètres → Mises à jour, ou automatiquement au démarrage puis toutes les
   30 min), le cœur Rust télécharge `frontend.json` et l'archive (hôtes GitHub uniquement, HTTPS),
   vérifie la signature avec la clé publique embarquée, puis sert la nouvelle interface à la place
   de l'interface intégrée. Un rechargement de la fenêtre suffit.

Conditions d'application :

- **Même code natif** : l'empreinte `scripts/native-fingerprint.mjs` (identique à
  `app/src-tauri/src/fingerprint.rs`, calculée par `build.rs`) couvre `app/src-tauri/src`,
  `capabilities`, `commands.txt`, `build.rs`, les `Cargo.toml` et `crates/*/src`. Dès qu'un de ces
  fichiers change, l'interface publiée est refusée par les binaires existants : publiez une release
  `vX.Y.Z` (mise à jour complète).
- `tauri.conf.json` (CSP, fenêtres) n'est pas couvert : une modification de la CSP nécessaire à
  l'interface doit aussi passer par une release.
- Build strictement plus récent que l'interface intégrée et que l'interface déjà installée.
- Démarrage surveillé : si la nouvelle interface ne confirme pas son démarrage
  (`frontend_boot_ok`), le lancement suivant revient à l'interface intégrée et ce build est écarté.

Sans le secret `TAURI_SIGNING_PRIVATE_KEY` et la variable `TAURI_UPDATER_PUBKEY`, rien n'est publié
et les applications refusent toute interface (comportement sûr).

## Signature de code des installateurs (comptes et coûts indicatifs, 2026)

| Plateforme | Ce qu'il faut | Coût | Secrets CI |
|------------|---------------|------|------------|
| macOS | Apple Developer Program (certificat « Developer ID Application » + notarisation) | 99 USD / an | `APPLE_CERTIFICATE` (p12 base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (mot de passe d'app), `APPLE_TEAM_ID` |
| Windows | Certificat Authenticode OV/EV (DigiCert, Sectigo, SSL.com…) **ou** Azure Trusted Signing | OV ≈ 200–400 USD/an, EV ≈ 300–600 USD/an ; Azure Trusted Signing ≈ 10 USD/mois | selon fournisseur (voir doc Tauri « Windows code signing ») |
| Linux | Aucun obligatoire (signature GPG optionnelle des paquets) | 0 | — |
| Android | Keystore de publication (gratuit) ; Google Play Console si publication sur le Store | 0 (Play : 25 USD une fois) | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` |
| iOS | Apple Developer Program (même compte que macOS) + profil de provisionnement | inclus dans les 99 USD | `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`, `APPLE_TEAM_ID` |

Sans certificats, les installateurs fonctionnent mais Windows SmartScreen et macOS Gatekeeper
afficheront un avertissement (macOS : clic droit → Ouvrir).

## Android

- Projet généré : `app/src-tauri/gen/android` (commité).
- Build local : `ANDROID_HOME=… NDK_HOME=… npx tauri android build --apk`.
- Stockage des secrets : le trousseau desktop n'existe pas sur Android ; les secrets sont chiffrés
  (XChaCha20-Poly1305, sous-clé de la phrase secrète) dans la base SQLCipher. Un plugin natif
  Android Keystore (enveloppe de la clé maîtresse, biométrie) est la prochaine étape.
- Détection root : `cc_core::security` (su, Magisk…) → bannière d'avertissement.

## iOS (préparé)

- Activer `IOS_ENABLED=true` (variable du dépôt) et fournir les secrets Apple.
- Détection jailbreak : `cc_core::security` (Cydia, Sileo, `/var/jb`…).
- Keychain : même approche que pour Android (plugin natif à brancher sur le trait `SecretStore`).
