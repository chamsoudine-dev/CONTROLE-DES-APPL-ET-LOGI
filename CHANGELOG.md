# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

## [2.2.0] — 2026-11-27

### Phase 1 — Design "Premium Ultra"
- Design tokens centralisés en HSL (couleurs, rayons, ombres, espacements, durées d'animation).
- Thème clair et sombre avec `[data-theme="dark"]` et `[data-theme="light"]`.
- Nouveaux composants UI : `StatCard` avec sparkline SVG, `Skeleton` animé amélioré, `EmptyState` enrichu, `Drawer`, `Tabs`, `Switch`, `SegmentedControl`, `CardDepth`, `BorderFine`.
- Micro-interactions 150-200ms avec `prefers-reduced-motion` respecté.
- Focus visible WCAG AA, navigation clavier, libellés ARIA.
- Typography Inter embarquée, échelle typographique stricte, chiffres tabulaires pour les statistiques.

### Phase 2 — Tableau de bord amélioré
- À venir...

### Phase 3 — Paramètres solides et robustes
- À venir...

### Phase 4 — Durcissement sécurité
- À venir...

### Phase 5 — Qualité et livraison
- À venir...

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
