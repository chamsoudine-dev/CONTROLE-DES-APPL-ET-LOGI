-- Évolution multi-comptes v2 : séparation stricte des credentials OAuth (access/refresh/rotation/révocation)
-- et traçabilité de la source d'identité externe, sans perte des comptes PAT existants.

CREATE TABLE oauth_credentials (
  id                   TEXT PRIMARY KEY,
  account_id           TEXT NOT NULL REFERENCES external_accounts(id) ON DELETE CASCADE,
  provider             TEXT NOT NULL,
  auth_method          TEXT NOT NULL CHECK (auth_method IN ('pat', 'oauth_pkce')),
  access_secret_id     TEXT REFERENCES secrets_meta(id) ON DELETE SET NULL,
  refresh_secret_id    TEXT REFERENCES secrets_meta(id) ON DELETE SET NULL,
  token_type           TEXT NOT NULL DEFAULT 'Bearer',
  granted_scopes       TEXT NOT NULL DEFAULT '[]',
  allowed_project_refs TEXT,
  issued_at            TEXT NOT NULL,
  expires_at           TEXT,
  last_refreshed_at    TEXT,
  revoked_at           TEXT,
  is_active            INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX oauth_credentials_account ON oauth_credentials(account_id, is_active);

ALTER TABLE external_identities ADD COLUMN identity_source TEXT NOT NULL DEFAULT 'token_hmac';
ALTER TABLE external_identities ADD COLUMN verified_at TEXT;

ALTER TABLE external_accounts ADD COLUMN active_credential_id TEXT;

-- Reprise transparente des comptes PAT déjà présents en v2.4.0.
INSERT INTO oauth_credentials(
  id, account_id, provider, auth_method, access_secret_id, refresh_secret_id,
  token_type, granted_scopes, allowed_project_refs, issued_at, expires_at,
  last_refreshed_at, revoked_at, is_active
)
SELECT
  'cred:' || id,
  id,
  provider,
  CASE WHEN auth_kind = 'oauth' THEN 'oauth_pkce' ELSE 'pat' END,
  secret_id,
  NULL,
  'Bearer',
  scopes,
  NULL,
  connected_at,
  expires_at,
  NULL,
  CASE WHEN status = 'revoked' THEN COALESCE(last_checked_at, connected_at) ELSE NULL END,
  CASE WHEN status = 'revoked' THEN 0 ELSE 1 END
FROM external_accounts;

UPDATE external_accounts SET active_credential_id = 'cred:' || id;

UPDATE external_identities
SET identity_source = CASE WHEN external_id LIKE 'token:%' THEN 'token_hmac' ELSE 'oauth_profile' END;
