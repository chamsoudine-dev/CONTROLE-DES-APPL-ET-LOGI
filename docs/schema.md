# Schéma SQLite (SQLCipher)

La source de vérité est `crates/core/migrations/*.sql`, appliquée au démarrage par
`cc_core::db::migrate` (numéro de version dans `PRAGMA user_version`, migrations
dans une transaction, jamais modifiées une fois publiées).

```mermaid
erDiagram
  profiles ||--o{ devices : "possède"
  apps ||--o{ environments : ""
  apps ||--o{ connectors : ""
  apps ||--o{ secrets_meta : ""
  apps ||--o{ env_vars : ""
  apps ||--o{ permissions : "matrice"
  apps ||--o{ media_assets : ""
  apps ||--o{ repo_events : ""
  apps ||--o{ products : ""
  products ||--o{ sales : ""
  customers ||--o{ sales : ""
  products ||--o{ licenses : ""
  customers ||--o{ licenses : ""
  licenses ||--o| revocations : ""
  sync_events }o--|| sync_records : "fusion LWW"
  external_accounts ||--|| external_identities : "identifié par"
  external_accounts ||--o{ oauth_credentials : "credentials"
  external_accounts ||--o{ provider_connections : "voit"
  organizations ||--o{ external_projects : "contient"
  external_projects ||--o{ provider_connections : "accessible via"
  external_projects ||--o{ application_connections : "alimente"
  apps ||--o{ application_connections : "par fournisseur"
```

| Table | Contenu | Remarque sécurité |
|-------|---------|-------------------|
| profiles | profil local, réglages 2FA, dépôts | secret TOTP chiffré par SQLCipher |
| devices | appareils appairés, révocation | |
| roles | owner / admin / viewer | |
| apps | applications suivies + mode d'accès | |
| environments | development / preview / production | |
| connectors | fournisseur, config non secrète, référence de secret | |
| secrets_meta | **métadonnées** des secrets (4 derniers caractères, empreinte HMAC) | la valeur est dans le trousseau |
| env_vars | variables d'environnement par appli | valeurs sensibles = lien vers un secret |
| permissions | matrice d'actions par appli | |
| products, customers, sales | catalogue, clients, ventes | |
| licenses | jetons PASETO émis, clé lisible | jetons publics (signés), pas de secret |
| revocations, revocation_lists | révocations et listes signées publiées | `seq` monotone (anti-rollback) |
| media_assets | médias publiés | |
| repo_events, poll_state | événements GitHub, ETag | |
| external_accounts | comptes externes multi-comptes (statut, scopes, label) | sans clé e-mail |
| external_identities | identifiant externe stable `(provider, external_id)` | jamais l'e-mail comme clé |
| oauth_credentials | `access_secret_id`, `refresh_secret_id`, expiration, révocation | valeurs dans le trousseau ; local à l'appareil pour OAuth |
| organizations, external_projects | organisations et projets dédupliqués globalement | unicité `(provider, external_ref)` |
| provider_connections | liens compte ↔ organisation / projet | id déterministe pour synchro LWW |
| application_connections | rattachement appli ↔ projet ↔ compte source | indépendance stricte des providers |
| sync_events, sync_records, sync_conflicts | journal, état fusionné, conflits | chiffrés avant envoi |
| audit_logs | journal chaîné SHA-256 | triggers : append-only |
| settings | réglages clé/valeur | |
