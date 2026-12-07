# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

## [2.7.0] — non publiée

### Version commerciale : activation par licence
- **Activation par clé de licence** au premier lancement : vérification hors ligne (signature Ed25519, produit « Control Center », dates). Sans licence valide, le coffre ne peut être ni créé ni ouvert. Clé publique et produit embarqués à la construction (`CC_ACTIVATION_PUBKEYS`, `CC_ACTIVATION_PRODUCT_ID`) ; sans eux, aucune activation n'est exigée.
- **Révocation** : liste signée téléchargée au démarrage (`CC_ACTIVATION_REVOCATION_URL`), conservée hors ligne, protégée contre le rejeu d'une liste plus ancienne.
- **Paramètres → Mises à jour** : titulaire, type et expiration de la licence ; retrait de la licence pour changer d'ordinateur.
- **Licences → Produits** : identifiant du produit affiché et copiable.
- **Licences** : application propriétaire (`LICENSE`, modèle de contrat à compléter) ; SDK et `crates/license` restent sous MIT ou Apache 2.0 ; `THIRD_PARTY_LICENSES.md` généré par `scripts/third-party-licenses.sh`.
- **Guides** : `docs/vendre.md` (vendeur) et `docs/guide-acheteur.md` (acheteur).

## [2.6.0] — 2026-12-07

### Dépôt : workflows, exécutions, releases et fichiers ; Vercel sans identifiants à recopier
- **Section Dépôt en onglets** (Activité, Workflows, Exécutions, Releases, Fichiers) avec un sélecteur de branche commun.
- **Workflows** : liste des workflows du dépôt ; ceux qui acceptent `workflow_dispatch` se lancent depuis un formulaire généré à partir de leurs champs (listes, booléens, valeurs par défaut, champs requis) ; les autres expliquent comment les rendre lançables.
- **Exécutions** : statut en direct (actualisation automatique pendant qu'une exécution tourne), détail des jobs et de l'étape en échec, « Relancer les échecs », « Tout relancer », « Annuler ».
- **Releases** : version suivante proposée (correctif / mineure / majeure), branche de départ, notes générées depuis les commits, pré-version, brouillon, contrôle des tags existants.
- **Fichiers** : explorateur par branche, éditeur, aperçu des changements ligne à ligne, envoi direct ou sur une nouvelle branche avec pull request, création et suppression de fichiers. Nouveau droit **« Modifier le code (fichiers) »**, désactivé par défaut (activation avec ré-authentification), et conflits détectés si le fichier a changé entre-temps.
- **Vercel** : seul le jeton est demandé ; « Trouver mes projets » liste les projets (compte et équipes) et présélectionne celui relié au dépôt GitHub de l'application.
- **Fiche application** : bouton « Ajouter un service » pour relier un hébergeur ou une base à une application existante.

## [2.5.0] — 2026-12-06

### Mise à jour instantanée de l'interface depuis GitHub
- **Interface mise à jour sans réinstaller** : chaque push sur `main` déclenche `frontend-ota.yml`, qui construit l'interface, la signe (clé minisign des mises à jour) et la publie dans la pré-release `frontend-latest`. L'application la télécharge, vérifie la signature et l'applique par simple rechargement (desktop et Android).
- **Compatibilité garantie** : l'interface n'est appliquée que si elle a été construite pour le même code natif (empreinte SHA-256 de `src-tauri`, `crates`, commandes et droits) ; sinon la mise à jour complète reste nécessaire.
- **Garde-fous** : signature obligatoire, build strictement croissant (pas de retour en arrière), archive bornée et chemins normalisés, démarrage surveillé avec retour automatique à l'interface intégrée si la nouvelle interface ne démarre pas, bouton « Revenir à l'interface intégrée ».
- **Paramètres → Mises à jour** : nouvelle carte « Interface (mise à jour instantanée) » et option « Installer automatiquement les nouvelles versions de l'interface » (vérification au démarrage puis toutes les 30 minutes, bandeau « Recharger »).

## [2.4.0] — 2026-12-03

### Multi-comptes, OAuth 2.1 Supabase, Fiche Application et Gmail optionnel
- **OAuth 2.1 + PKCE Supabase** : connexion via navigateur système et boucle locale `127.0.0.1` (`state` anti-CSRF, PKCE `S256`), support d'un relais stateless (`scripts/supabase-oauth-relay`) ou mode développeur direct, rafraîchissement automatique sérialisé par compte (protection contre les refresh tokens rotatifs) et révocation distante à la déconnexion.
- **Modèle `oauth_credentials` (migration 0004)** : séparation stricte entre compte, identité externe stable (`oauth_profile` / `jwt_sub` / `org_set` / `token_hmac`, sans jamais utiliser l'e-mail comme clé), credentials OAuth (`access_secret_id`, `refresh_secret_id`, scopes, expiration, révocation) et rattachements applicatifs.
- **Fiche Application & Assistant Nouvel App** : nouvelle section `Supabase` affichant projet, `Project Ref`, organisation, compte source, e-mail d'identité, statut, région, dernière vérification, applications associées (prévention des doublons), changement de compte/projet et résolution dynamique du jeton dans `load_connector` (indépendance stricte GitHub / Vercel / Supabase).
- **Intégration Gmail optionnelle** : flux natif Google OAuth PKCE (`openid email profile` + `gmail.readonly` ou `gmail.metadata`) et assistant de découverte **100 % en mémoire volatile** (aucun e-mail stocké en base, aucune extraction de secrets, aucune connexion automatique à Supabase).
- **Page Intégrations (socle v2.4.0)** : cartes par compte, projets sans doublon, reprise idempotente des connecteurs PAT existants et journal d'audit chaîné.

## [2.3.0] — 2026-11-30

### Design
- Palette « Graphite bleu-gris » : neutres et accent ardoise, en thème sombre et clair (contrastes vérifiés).
- Accueil repensé : salutation, score de santé global (disponibilité, alertes, quota, licences, synchro), indicateurs avec revenus, points d'attention actionnables, temps de réponse des applications, activité des dépôts sur 14 jours et raccourcis.

### Journal d'audit (nouvelle page)
- Vérification de la chaîne SHA-256 à l'ouverture, empreinte de tête, maillon précédent affiché pour chaque entrée.
- Indicateurs : volume et variation, taux d'échec, actions sensibles, activité hors heures, anomalies.
- Carte de contrôle de Shewhart (μ ± 3σ) et z-score robuste (médiane/MAD) pour repérer les pics.
- Signaux de sécurité : rafales d'échecs, échecs d'authentification, refus de politique, secrets affichés, actions sensibles hors heures.
- Rythme hebdomadaire (jour × heure), classement des actions, répartition par catégorie et sensibilité, statistiques descriptives (moyenne, σ, intervalles médian et P95, entropie).
- Explorateur filtrable (période, catégorie, résultat, sensibilité, recherche), export CSV et JSON.
- Corrige l'export du journal dans Paramètres (paramètres invalides).

### Licences
- Vue d'ensemble : revenus 30 jours, licences actives et à renouveler, applications vendues, applications protégées par licence.
- Prolongation et révocation dans de vraies fenêtres (plus de boîtes du navigateur), cartes produits, historique client.

### Synchronisation
- Schéma du flux appareil ⇄ dépôt chiffré ⇄ autres appareils, état en un coup d'œil, résultat du dernier échange, cartes d'appareils, conflits champ par champ, zone sensible pour la rotation de clé.

## [2.2.2] — 2026-11-30

### Mises à jour
- L'application cherche ses mises à jour dans le bon dépôt (`chamsoudine-dev/CONTROLE-DES-APPL-ET-LOGI`).
- Paramètres → Mises à jour : bouton « Rechercher une mise à jour », notes de version et installation en un clic.
- Recherche automatique au démarrage (désactivable) : un bandeau propose la nouvelle version ; rien n'est installé sans accord.
- Les versions 2.2.1 et antérieures ne peuvent pas se mettre à jour seules : installez la 2.2.2 une fois à la main.

## [2.2.1] — 2026-11-30

### Corrigé
- Interface affichée sans style depuis la v2 : Tailwind pointait vers des variables CSS définies dans un fichier jamais chargé. Couleurs, espacements et opacités (`bg-success/10`…) fonctionnent de nouveau.
- Le thème choisi dans Paramètres (clair, sombre, système) s'applique dès le démarrage, et suit le système en mode « Système ».
- Sécurité : passage à `ed25519-dalek` 3 (`curve25519-dalek` 5.1), qui corrige RUSTSEC-2026-0620.

### Design « Graphite » (v3)
- Palette sombre par défaut et thème clair, une seule couleur d'accent, bordures fines.
- Barre latérale avec Notifications et Médias, barre du haut avec recherche rapide (Ctrl K), indicateur du coffre et profil.
- Tableau de bord : indicateurs avec jauge de quota, tableau des applications, activité récente ; un seul appel de statut par appli.
- Écran verrouillé et premier lancement (mise en page en deux parties) repensés.

### CI
- Test E2E du premier lancement au clavier, attente réelle de l'ouverture de la fenêtre, journaux en cas d'échec.
- `cargo-audit` autorisé à publier son rapport.

## [2.2.0] — 2026-11-29

### Phase 1 — Design "Premium Ultra"
- Design tokens centralisés en HSL (couleurs, rayons, ombres, espacements, durées d'animation).
- Thème clair et sombre avec `[data-theme="dark"]` et `[data-theme="light"]`.
- Nouveaux composants UI : `StatCard` avec sparkline SVG, `Skeleton` animé amélioré, `EmptyState` enrichu, `Drawer`, `Tabs`, `Switch`, `SegmentedControl`, `CardDepth`, `BorderFine`.
- Micro-interactions 150-200ms avec `prefers-reduced-motion` respecté.
- Focus visible WCAG AA, navigation clavier, libellés ARIA.
- Typography Inter embarquée, échelle typographique stricte, chiffres tabulaires pour les statistiques.

### Phase 2 — Tableau de bord amélioré
- Bandeau KPI : applications en ligne/hors ligne, quota GitHub, alertes, licences à échéance.
- Composant `DashboardKPIs` avec `StatCard` et sparkline SVG.
- Hook `useDashboardKPIs` pour charger les KPIs en parallèle.
- Actualisation automatique toutes les 60s.

### Phase 3 — Paramètres solides et robustes
- Réorganisation en 11 sections avec recherche : Général, Apparence, Sécurité, Confidentialité, Comptes et jetons, Synchronisation, Sauvegardes, Mises à jour, Notifications, Avancé et diagnostics, À propos.
- Composant `SettingsSearch` pour filtrer les sections en temps réel.
- Sections repliables avec animation fluide.
- Sécurité : autolock, 2FA, PIN, phrase secrète, rappel expiration jeton GitHub (7/14/30/60/90 jours).
- Confidentialité : masquage secrets par défaut, flou focus/inactivité, effacement presse-papiers auto (10/30/60/120s), option "ne jamais afficher".
- Synchronisation : dépôt chiffré, appareils, phrase secrète, QR pairing.
- Sauvegardes : export/import `.ccvault`, rappels périodiques, vérification intégrité AEAD.
- Mises à jour : explication détaillée erreur "Could not fetch a valid release JSON" (aucune Release publiée).
- Avancé : diagnostic sans secret, réinitialisation protégée par phrase, journal audit avec recherche/filtres/export.
- Lecture version depuis `app_version` (commande Rust), pas hardcodé.
- Bouton "Rétablir les valeurs par défaut" par section.

### Phase 4 — Durcissement sécurité
- Job CI gitleaks : scan secrets dans le dépôt ET l'historique (fetch-depth: 0).
- `.gitignore` : ajout clés, keystores, minisign, certificats.
- CSP Tauri : stricte (default-src 'self', script-src 'self', object-src 'none').
- Capabilities : minimales (pas de shell, fs, http libre).
- Rust release profile : LTO, codegen-units=1, strip, panic=abort.
- zeroize : utilisé pour SecretValue.
- npm audit : 3 vulnérabilités documentées (1 modérée vitest, 2 critiques tinypool) - nécessitent breaking change vers vitest 5.x.
- sourcemaps : désactivées en production (vite.config.ts: sourcemap: false).
- console.* : retirées via build Vite (minification).
- DevTools : désactivées en release via Tauri.

### Phase 5 — Qualité et livraison
- Tests Vitest : 17 tests UI (DashboardKPIs, SettingsSearch, Switch, SegmentedControl, PermissionMatrix, LockScreen, Onboarding).
- Tests Rust : existants conservés (136 tests workspace).
- `CHANGELOG.md` et `docs/user-guide.md` mis à jour.
- Build propre : `npm run typecheck && npm run lint && npm run test && npm run build` tout passe.
- Version 2.2.0 alignée partout (package.json, tauri.conf.json, Cargo.toml workspace).

---

## [1.0.0] — 2026-11-23

Première version complète.

### Phase 7 — Qualité finale et livraison
- CI bloquante : fmt, clippy pedantic, tests, e2e, cargo-audit, cargo-deny, npm audit, CodeQL, fuzzing, couverture ≥ 80 % ; Dependabot.
- Tests UI (Vitest + Testing Library) ; couverture des crates 96,7 % des lignes.
- Sécurité : mise à jour de SQLite/SQLCipher (`rusqlite` 0.43, RUSTSEC-2026-0459) ; revue finale menace par menace.
- Documentation : guide utilisateur, guide développeur, plan de réponse aux incidents, rapport final.

### Phase 6 — Distribution, mises à jour et mobile
- Workflow `release.yml` (tauri-action) à chaque tag `vX.Y.Z` : `.msi`/`.exe`, `.dmg` universel, `.AppImage`/`.deb`, `.apk` signé, archive ZIP du code source, `latest.json`.
- Mises à jour signées (minisign) avec anti-rétrogradation (`requireSignedVersion`) ; clé publique injectée par la CI ; écran « Mises à jour » (notes, progression, redémarrage).
- Documentation de la signature de code (Apple, Authenticode/Azure Trusted Signing, keystore Android) et des coûts.
- Android : projet Tauri généré, interface mobile (barre de navigation inférieure), stockage chiffré en base, détection root ; iOS préparé (détection jailbreak, job conditionnel).

### Phase 5 — Licences sans serveur permanent
- Produits (perpétuelle, abonnement, essai), clients, ventes ; couche `PaymentProvider` (saisie manuelle ; Mobile Money et fournisseur international prévus).
- Licence = jeton PASETO v4.public signé Ed25519 (produit, client, dates, options, `kid`) + clé lisible `XXXX-XXXX-XXXX-XXXX`.
- Révocation : liste signée numérotée publiée automatiquement dans un dépôt GitHub public ; anti-rollback et délai de grâce hors ligne côté client.
- Prolongation, export CSV (protégé contre l'injection de formules).
- SDK TypeScript, Rust et Go + exemple d'intégration ; jeux de test partagés générés par la crate Rust.
- Fuzzing (cargo-fuzz) : licences, listes de révocation, import `.ccvault`, réponses d'API.
- Corrigé : la vérification des dates utilisait l'horloge système de `pasetors` au lieu de l'horloge injectée.

### Phase 4 — Synchronisation chiffrée
- Journal d'événements par enregistrement horodaté par HLC ; lots chiffrés XChaCha20-Poly1305 (clé Argon2id de la phrase secrète) poussés dans le dépôt privé.
- Fusion automatique (dernier écrivain gagnant) avec convergence garantie ; conflits concurrents conservés et résolubles manuellement.
- Ajout d'un appareil par QR code + phrase secrète ; révocation d'un appareil perdu et rotation de l'époque.
- Synchronisation automatique au déverrouillage et périodiquement.

### Phase 3 — Suivi du code, déploiements et médias
- Suivi GitHub périodique par requêtes conditionnelles (ETag), lecture des en-têtes de quota, réserve de 100 requêtes, intervalle adaptatif.
- Notifications natives : nouveau push (VS Code, autre machine…), fin de CI/déploiement, release.
- Actions : redéployer, rollback, déclencher un workflow, créer tag + release, relancer une exécution, envoyer les variables.
- Tableau de bord : santé des URL, dernier déploiement, alertes (clés expirées/trop puissantes, CI en échec), quota GitHub.
- Fiche appli : dépôt, déploiements, services, médias, droits.
- Médias : conversion WebP (redimensionnement ≤ 2048 px) puis envoi vers Supabase Storage, Firebase Storage ou Cloudinary ; URL copiable.

### Phase 2 — Coffre, applications et droits
- Trait `Connector` (test, permissions lecture/écriture, santé, ressources, actions) et connecteurs GitHub, Vercel, Supabase (gestion / service_role), Firebase (compte de service, IAM réel), Netlify, Cloudflare Pages, Cloudinary (upload signé), personnalisé (Bearer, en-tête, Basic, OAuth2 client credentials).
- Détection des clés trop puissantes et recommandations de portées minimales.
- Onglet Environnements & Clés : secrets par appli/environnement, révéler (ré-auth, masquage 30 s), tester, rotation guidée, suppression ; variables d'environnement, aperçu des différences, envoi vers l'hébergeur (valeurs résolues uniquement côté Rust).
- Import/export chiffré `.ccvault` (Argon2id + XChaCha20-Poly1305, AEAD vérifié avant parsing).
- Assistant « Ajouter une application », fiche appli, matrice de droits, rôles owner/admin/viewer.
- Exécuteur d'actions : politique → aperçu + jeton à usage unique → ré-auth si destructif → audit.

### Phase 1 — Socle sécurisé
- Coffre : phrase secrète Argon2id (64 Mio, t=3) → clé SQLCipher ; vérificateur HMAC ; changement de phrase (rekey).
- 2FA TOTP (QR code), PIN enveloppant la clé maîtresse dans le trousseau (5 essais), verrouillage auto, ré-authentification (2 min).
- Trousseau OS (`keyring`) avec repli chiffré XChaCha20-Poly1305 en base.
- Journal d'audit append-only chaîné SHA-256 (triggers SQL + vérification).
- Connexion GitHub (jeton fine-grained ou Device Flow), création/sélection du dépôt privé de sync.
- Paire Ed25519 de signature des licences (kid PASERK), sauvegarde chiffrée.
- Tauri : commandes en liste blanche (`commands.txt` ↔ capability), CSP stricte, `withGlobalTauri=false`.
- Tests : crypto, audit, vault, absence de secret en clair sur disque, e2e premier lancement.

### Phase 0 — Conception
- Modèle de menaces STRIDE, architecture (Mermaid), schéma SQLite, maquettes.
- Monorepo Cargo + application Tauri 2 / React / TypeScript strict / Tailwind.
- CI minimale (fmt, clippy, tests, lint/typecheck/build de l'interface).