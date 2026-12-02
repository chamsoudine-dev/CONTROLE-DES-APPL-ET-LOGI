-- Comptes externes multiples (Supabase d'abord, puis Google, GitHub, Vercel…).
-- Séparation : compte (carte) ≠ identité ≠ moyen d'accès ≠ organisation ≠ projet ≠ usage par une appli.

-- Un compte connecté. Le jeton est un secret global (secrets_meta, trousseau chiffré, synchronisé).
CREATE TABLE external_accounts (
  id              TEXT PRIMARY KEY,
  provider        TEXT NOT NULL,                 -- supabase | google | …
  label           TEXT NOT NULL,                 -- nom choisi par l'utilisateur
  auth_kind       TEXT NOT NULL CHECK (auth_kind IN ('pat','oauth')),
  secret_id       TEXT REFERENCES secrets_meta(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','expired','revoked','error')),
  status_detail   TEXT,
  scopes          TEXT NOT NULL DEFAULT '[]',    -- JSON : permissions accordées
  expires_at      TEXT,
  connected_at    TEXT NOT NULL,
  last_checked_at TEXT
);
CREATE INDEX external_accounts_provider ON external_accounts(provider);

-- Identité derrière un compte, quand le fournisseur la donne. Jamais l'e-mail comme clé.
CREATE TABLE external_identities (
  account_id   TEXT PRIMARY KEY REFERENCES external_accounts(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL,
  external_id  TEXT NOT NULL,                    -- identifiant stable chez le fournisseur
  email        TEXT,
  display_name TEXT,
  meta         TEXT NOT NULL DEFAULT '{}',
  UNIQUE(provider, external_id)
);

-- Une organisation, une seule ligne même si plusieurs comptes la voient.
CREATE TABLE organizations (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  external_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  meta        TEXT NOT NULL DEFAULT '{}',
  updated_at  TEXT NOT NULL,
  UNIQUE(provider, external_id)
);

-- Un projet externe (pour Supabase : le Project Ref), une seule ligne quel que soit le compte.
CREATE TABLE external_projects (
  id              TEXT PRIMARY KEY,
  provider        TEXT NOT NULL,
  external_ref    TEXT NOT NULL,
  name            TEXT NOT NULL,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  region          TEXT,
  status          TEXT,
  meta            TEXT NOT NULL DEFAULT '{}',
  updated_at      TEXT NOT NULL,
  UNIQUE(provider, external_ref)
);

-- Qui voit quoi : un compte ↔ une organisation ou un projet. Identifiant déterministe
-- « <compte>:org:<id> » ou « <compte>:project:<id> » : pas de doublon, même entre appareils.
CREATE TABLE provider_connections (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES external_accounts(id) ON DELETE CASCADE,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  project_id      TEXT REFERENCES external_projects(id) ON DELETE CASCADE,
  permissions     TEXT NOT NULL DEFAULT '[]',
  seen_at         TEXT NOT NULL,
  CHECK ((organization_id IS NULL) <> (project_id IS NULL))
);
CREATE INDEX provider_connections_account ON provider_connections(account_id);

-- Ce qu'une application utilise chez un fournisseur : un projet, via un compte choisi.
CREATE TABLE application_connections (
  id           TEXT PRIMARY KEY,
  app_id       TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL,
  project_id   TEXT NOT NULL REFERENCES external_projects(id) ON DELETE CASCADE,
  account_id   TEXT REFERENCES external_accounts(id) ON DELETE SET NULL,
  connector_id TEXT REFERENCES connectors(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE(app_id, provider)
);
