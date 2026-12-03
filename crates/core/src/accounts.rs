//! Comptes externes multiples (Supabase d'abord).
//!
//! Un compte (carte « Mes comptes connectés ») est séparé de son identité, de son moyen d'accès
//! (un secret global du trousseau), des organisations et projets qu'il voit, et de l'usage qu'en
//! fait une application. Plusieurs comptes d'un même fournisseur restent actifs en même temps :
//! ajouter, rafraîchir ou déconnecter un compte ne touche jamais aux autres.
//! L'e-mail n'est jamais une clé : l'unicité d'une identité porte sur (fournisseur, identifiant externe).
use crate::secrets::SecretValue;
use crate::vault::Session;
use crate::{keys, new_id, now_rfc3339, CoreError, Result};
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

pub const PROVIDERS: &[&str] = &["supabase", "google"];

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AuthKind {
    Pat,
    Oauth,
}

impl AuthKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Pat => "pat",
            Self::Oauth => "oauth",
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccountStatus {
    Active,
    Expired,
    Revoked,
    Error,
}

impl AccountStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Expired => "expired",
            Self::Revoked => "revoked",
            Self::Error => "error",
        }
    }
    fn parse(s: &str) -> Self {
        match s {
            "expired" => Self::Expired,
            "revoked" => Self::Revoked,
            "error" => Self::Error,
            _ => Self::Active,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Identity {
    pub external_id: String,
    pub email: Option<String>,
    pub display_name: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct OrgRef {
    pub id: String,
    pub external_id: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct AppRef {
    pub app_id: String,
    pub app_name: String,
    pub project_name: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct Account {
    pub id: String,
    pub provider: String,
    pub label: String,
    pub auth_kind: AuthKind,
    pub status: AccountStatus,
    pub status_detail: Option<String>,
    pub scopes: Vec<String>,
    pub expires_at: Option<String>,
    pub connected_at: String,
    pub last_checked_at: Option<String>,
    /// Quatre derniers caractères du jeton (affichage masqué uniquement).
    pub secret_last4: Option<String>,
    pub identity: Option<Identity>,
    pub identity_source: Option<String>,
    pub has_refresh_token: bool,
    pub allowed_project_refs: Option<Vec<String>>,
    pub last_refreshed_at: Option<String>,
    pub organizations: Vec<OrgRef>,
    pub projects_count: usize,
    pub apps: Vec<AppRef>,
}

/// Jeton OAuth et métadonnées de cycle de vie (séparés du compte et de l'identité).
#[derive(Clone, Debug)]
pub struct OAuthGrant {
    pub access_token: SecretValue,
    pub refresh_token: Option<SecretValue>,
    pub token_type: String,
    pub scopes: Vec<String>,
    pub allowed_project_refs: Option<Vec<String>>,
    pub expires_at: Option<String>,
}

/// Résultat d'une découverte chez le fournisseur (organisations et projets visibles).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Discovery {
    pub identity: Option<Identity>,
    #[serde(default)]
    pub identity_source: Option<String>,
    pub organizations: Vec<DiscoveredOrg>,
    pub projects: Vec<DiscoveredProject>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct DiscoveredOrg {
    pub external_id: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct DiscoveredProject {
    pub external_ref: String,
    pub name: String,
    pub organization_external_id: Option<String>,
    pub region: Option<String>,
    pub status: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct ProjectAccountAccess {
    pub account_id: String,
    pub label: String,
    pub auth_kind: AuthKind,
    pub status: AccountStatus,
    pub permissions: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct ProjectView {
    pub id: String,
    pub provider: String,
    pub external_ref: String,
    pub name: String,
    pub region: Option<String>,
    pub status: Option<String>,
    pub organization: Option<OrgRef>,
    pub updated_at: String,
    /// Comptes par lesquels ce projet est accessible (id, libellé).
    pub accounts: Vec<(String, String)>,
    /// Détail des comptes et permissions effectives sur ce projet.
    pub account_accesses: Vec<ProjectAccountAccess>,
    /// Applications qui utilisent ce projet (id, nom).
    pub apps: Vec<(String, String)>,
}

fn check_provider(p: &str) -> Result<()> {
    if PROVIDERS.contains(&p) {
        Ok(())
    } else {
        Err(CoreError::Validation(format!(
            "fournisseur non pris en charge : {p}"
        )))
    }
}

fn clean_label(label: &str) -> Result<String> {
    let l = label.trim();
    if l.is_empty() || l.chars().count() > 80 || l.chars().any(char::is_control) {
        return Err(CoreError::Validation(
            "nom de compte invalide (1 à 80 caractères)".into(),
        ));
    }
    Ok(l.to_owned())
}

fn short(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect()
}

fn validate_token(token: &SecretValue) -> Result<()> {
    if token.is_empty() || token.expose().len() > 16 * 1024 {
        return Err(CoreError::Validation("jeton vide ou trop long".into()));
    }
    Ok(())
}

fn validate_identity(identity: &Identity) -> Result<()> {
    if identity.external_id.trim().is_empty() || identity.external_id.len() > 256 {
        return Err(CoreError::Validation("identité externe invalide".into()));
    }
    Ok(())
}

fn cleanup_secret_ids(s: &Session, ids: &[String]) {
    for sid in ids {
        let _ = s.secrets.delete(sid);
        let _ = s
            .conn
            .lock()
            .execute("DELETE FROM secrets_meta WHERE id=?1", [sid]);
    }
}

fn account_oauth_secret_ids(conn: &rusqlite::Connection, account_id: &str) -> Result<Vec<String>> {
    let mut st = conn.prepare(
        "SELECT access_secret_id, refresh_secret_id FROM oauth_credentials WHERE account_id=?1",
    )?;
    let rows = st.query_map([account_id], |r| {
        Ok((
            r.get::<_, Option<String>>(0)?,
            r.get::<_, Option<String>>(1)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (acc, ref_tok) = row?;
        if let Some(a) = acc {
            out.push(a);
        }
        if let Some(rf) = ref_tok {
            out.push(rf);
        }
    }
    Ok(out)
}

/// Indique si le jeton OAuth expire avant `now + leeway_secs` (ou est déjà expiré).
pub fn needs_refresh(expires_at: Option<&str>, leeway_secs: i64) -> bool {
    let Some(raw) = expires_at else {
        return false;
    };
    let Ok(exp) = time::OffsetDateTime::parse(raw, &time::format_description::well_known::Rfc3339)
    else {
        return false;
    };
    let threshold = time::OffsetDateTime::now_utc() + time::Duration::seconds(leeway_secs.max(0));
    exp <= threshold
}

/// Identifiant d'une identité sans profil fournisseur : empreinte (HMAC) du jeton.
/// Le même jeton ajouté deux fois est ainsi reconnu, sans jamais stocker sa valeur.
pub fn token_identity(s: &Session, token: &SecretValue) -> String {
    format!("token:{}", keys::fingerprint(s, token))
}

/// Recherche un compte connecté par `(fournisseur, external_id)`.
pub fn find_account_by_identity(
    s: &Session,
    provider: &str,
    external_id: &str,
) -> Result<Option<(String, String)>> {
    find_by_identity(s, provider, external_id)
}

// ---------------------------------------------------------------------------- création

/// Connecte un nouveau compte. Échoue en `Conflict` si la même identité est déjà connectée
/// (il faut alors la renouveler plutôt que créer un doublon). N'affecte aucun autre compte.
pub fn create(
    s: &Session,
    provider: &str,
    label: &str,
    auth_kind: AuthKind,
    token: &SecretValue,
    identity: &Identity,
) -> Result<Account> {
    check_provider(provider)?;
    let label = clean_label(label)?;
    validate_token(token)?;
    validate_identity(identity)?;
    if let Some(existing) = find_by_identity(s, provider, &identity.external_id)? {
        return Err(CoreError::Conflict(format!(
            "ce compte est déjà connecté (« {} ») : renouvelez son accès",
            existing.1
        )));
    }
    let id = new_id();
    let cred_id = new_id();
    let secret_id = format!("account:{id}");
    keys::register_global(
        s,
        &secret_id,
        provider,
        &format!("Compte {provider} · {label}"),
        token,
        provider == "supabase",
        "[]",
    )?;
    let now = now_rfc3339();
    let id_src = if identity.external_id.starts_with("token:") {
        "token_hmac"
    } else {
        "oauth_profile"
    };
    let auth_method = if auth_kind == AuthKind::Oauth {
        "oauth_pkce"
    } else {
        "pat"
    };
    let res = (|| -> Result<()> {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute(
            "INSERT INTO external_accounts(id, provider, label, auth_kind, secret_id, active_credential_id, status, connected_at)
             VALUES (?1,?2,?3,?4,?5,?6,'active',?7)",
            params![id, provider, label, auth_kind.as_str(), secret_id, cred_id, now],
        )?;
        tx.execute(
            "INSERT INTO external_identities(account_id, provider, external_id, email, display_name, identity_source, verified_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![
                id,
                provider,
                identity.external_id,
                identity.email.as_deref().map(|e| short(e, 254)),
                identity.display_name.as_deref().map(|n| short(n, 120)),
                id_src,
                now
            ],
        )?;
        tx.execute(
            "INSERT INTO oauth_credentials(id, account_id, provider, auth_method, access_secret_id, refresh_secret_id, token_type, granted_scopes, issued_at, is_active)
             VALUES (?1,?2,?3,?4,?5,NULL,'Bearer','[]',?6,1)",
            params![cred_id, id, provider, auth_method, secret_id, now],
        )?;
        tx.commit()?;
        Ok(())
    })();
    if let Err(e) = res {
        cleanup_secret_ids(s, &[secret_id]);
        return Err(e);
    }
    s.audit(
        "account.connect",
        &id,
        &serde_json::json!({"provider": provider, "auth": auth_kind.as_str()}),
        "ok",
    )?;
    get(s, &id)
}

/// Connecte un nouveau compte via OAuth 2.1 + PKCE avec stockage séparé du couple
/// `access_token` / `refresh_token` dans `oauth_credentials` et le trousseau chiffré.
pub fn create_oauth(
    s: &Session,
    provider: &str,
    label: &str,
    grant: &OAuthGrant,
    identity: &Identity,
    identity_source: &str,
) -> Result<Account> {
    check_provider(provider)?;
    let label = clean_label(label)?;
    validate_token(&grant.access_token)?;
    if let Some(rf) = &grant.refresh_token {
        validate_token(rf)?;
    }
    validate_identity(identity)?;
    if let Some(existing) = find_by_identity(s, provider, &identity.external_id)? {
        return Err(CoreError::Conflict(format!(
            "ce compte est déjà connecté (« {} ») : renouvelez son accès",
            existing.1
        )));
    }
    let id = new_id();
    let cred_id = new_id();
    let access_secret_id = format!("oauth:acc:{cred_id}");
    let scopes_json = serde_json::to_string(&grant.scopes)?;
    let refs_json = grant
        .allowed_project_refs
        .as_ref()
        .map(serde_json::to_string)
        .transpose()?;
    keys::register_global(
        s,
        &access_secret_id,
        provider,
        &format!("OAuth {provider} · {label}"),
        &grant.access_token,
        false,
        &scopes_json,
    )?;
    let refresh_secret_id = match &grant.refresh_token {
        Some(rf) => {
            let rsid = format!("oauth:ref:{cred_id}");
            if let Err(e) = keys::register_global(
                s,
                &rsid,
                provider,
                &format!("OAuth Refresh {provider} · {label}"),
                rf,
                false,
                &scopes_json,
            ) {
                cleanup_secret_ids(s, &[access_secret_id]);
                return Err(e);
            }
            Some(rsid)
        }
        None => None,
    };
    let now = now_rfc3339();
    let mut created_secrets = vec![access_secret_id.clone()];
    if let Some(r) = &refresh_secret_id {
        created_secrets.push(r.clone());
    }
    let res = (|| -> Result<()> {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute(
            "INSERT INTO external_accounts(id, provider, label, auth_kind, secret_id, active_credential_id, status, scopes, expires_at, connected_at, last_checked_at)
             VALUES (?1,?2,?3,'oauth',?4,?5,'active',?6,?7,?8,?8)",
            params![
                id,
                provider,
                label,
                access_secret_id,
                cred_id,
                scopes_json,
                grant.expires_at,
                now
            ],
        )?;
        tx.execute(
            "INSERT INTO external_identities(account_id, provider, external_id, email, display_name, identity_source, verified_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![
                id,
                provider,
                identity.external_id,
                identity.email.as_deref().map(|e| short(e, 254)),
                identity.display_name.as_deref().map(|n| short(n, 120)),
                short(identity_source, 40),
                now
            ],
        )?;
        tx.execute(
            "INSERT INTO oauth_credentials(id, account_id, provider, auth_method, access_secret_id, refresh_secret_id, token_type, granted_scopes, allowed_project_refs, issued_at, expires_at, is_active)
             VALUES (?1,?2,?3,'oauth_pkce',?4,?5,?6,?7,?8,?9,?10,1)",
            params![
                cred_id,
                id,
                provider,
                access_secret_id,
                refresh_secret_id,
                short(&grant.token_type, 32),
                scopes_json,
                refs_json,
                now,
                grant.expires_at
            ],
        )?;
        tx.commit()?;
        Ok(())
    })();
    if let Err(e) = res {
        cleanup_secret_ids(s, &created_secrets);
        return Err(e);
    }
    s.audit(
        "account.connect",
        &id,
        &serde_json::json!({
            "provider": provider,
            "auth": "oauth",
            "has_refresh": refresh_secret_id.is_some(),
            "scopes": grant.scopes
        }),
        "ok",
    )?;
    get(s, &id)
}

fn find_by_identity(
    s: &Session,
    provider: &str,
    external_id: &str,
) -> Result<Option<(String, String)>> {
    Ok(s.conn
        .lock()
        .query_row(
            "SELECT a.id, a.label FROM external_identities i JOIN external_accounts a ON a.id = i.account_id
             WHERE i.provider=?1 AND i.external_id=?2",
            params![provider, external_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?)
}

// ---------------------------------------------------------------------------- lecture

fn account_row(r: &Row<'_>) -> rusqlite::Result<Account> {
    let scopes: String = r.get(6)?;
    let kind: String = r.get(3)?;
    let status_raw: String = r.get(4)?;
    let auth_kind = if kind == "oauth" {
        AuthKind::Oauth
    } else {
        AuthKind::Pat
    };
    let mut status = AccountStatus::parse(&status_raw);
    let mut status_detail: Option<String> = r.get(5)?;
    let cred_id: Option<String> = r.get(15)?;
    if auth_kind == AuthKind::Oauth && cred_id.is_none() && status == AccountStatus::Active {
        status = AccountStatus::Expired;
        status_detail = Some("Autorisation OAuth requise sur cet appareil".into());
    }
    let refs_raw: Option<String> = r.get(17)?;
    let allowed_project_refs = refs_raw
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<String>>(s).ok());
    Ok(Account {
        id: r.get(0)?,
        provider: r.get(1)?,
        label: r.get(2)?,
        auth_kind,
        status,
        status_detail,
        scopes: serde_json::from_str(&scopes).unwrap_or_default(),
        expires_at: r.get(7)?,
        connected_at: r.get(8)?,
        last_checked_at: r.get(9)?,
        secret_last4: r.get(10)?,
        identity: match r.get::<_, Option<String>>(11)? {
            Some(external_id) => Some(Identity {
                external_id,
                email: r.get(12)?,
                display_name: r.get(13)?,
            }),
            None => None,
        },
        identity_source: r.get(14)?,
        has_refresh_token: r.get::<_, Option<String>>(16)?.is_some(),
        allowed_project_refs,
        last_refreshed_at: r.get(18)?,
        organizations: Vec::new(),
        projects_count: 0,
        apps: Vec::new(),
    })
}

const ACOLS: &str =
    "a.id, a.provider, a.label, a.auth_kind, a.status, a.status_detail, a.scopes, COALESCE(oc.expires_at, a.expires_at),
  a.connected_at, a.last_checked_at, m.last4, i.external_id, i.email, i.display_name, i.identity_source,
  oc.id, oc.refresh_secret_id, oc.allowed_project_refs, oc.last_refreshed_at";
const AFROM: &str = "external_accounts a
  LEFT JOIN oauth_credentials oc ON oc.id = a.active_credential_id AND oc.is_active = 1
  LEFT JOIN secrets_meta m ON m.id = COALESCE(oc.access_secret_id, a.secret_id)
  LEFT JOIN external_identities i ON i.account_id = a.id";

fn enrich(s: &Session, mut a: Account) -> Result<Account> {
    let c = s.conn.lock();
    let mut st = c.prepare(
        "SELECT o.id, o.external_id, o.name FROM provider_connections pc JOIN organizations o ON o.id = pc.organization_id
         WHERE pc.account_id=?1 ORDER BY o.name",
    )?;
    a.organizations = st
        .query_map([&a.id], |r| {
            Ok(OrgRef {
                id: r.get(0)?,
                external_id: r.get(1)?,
                name: r.get(2)?,
            })
        })?
        .collect::<std::result::Result<_, _>>()?;
    a.projects_count = c.query_row(
        "SELECT count(*) FROM provider_connections WHERE account_id=?1 AND project_id IS NOT NULL",
        [&a.id],
        |r| r.get::<_, u32>(0),
    )? as usize;
    let mut st = c.prepare(
        "SELECT ap.id, ap.name, p.name FROM application_connections ac
         JOIN apps ap ON ap.id = ac.app_id JOIN external_projects p ON p.id = ac.project_id
         WHERE ac.account_id=?1 ORDER BY ap.name",
    )?;
    a.apps = st
        .query_map([&a.id], |r| {
            Ok(AppRef {
                app_id: r.get(0)?,
                app_name: r.get(1)?,
                project_name: r.get(2)?,
            })
        })?
        .collect::<std::result::Result<_, _>>()?;
    Ok(a)
}

pub fn get(s: &Session, id: &str) -> Result<Account> {
    let a = s
        .conn
        .lock()
        .query_row(
            &format!("SELECT {ACOLS} FROM {AFROM} WHERE a.id=?1"),
            [id],
            account_row,
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound("compte".into()))?;
    enrich(s, a)
}

/// Tous les comptes (optionnellement d'un fournisseur), du plus ancien au plus récent.
pub fn list(s: &Session, provider: Option<&str>) -> Result<Vec<Account>> {
    let base: Vec<Account> = {
        let c = s.conn.lock();
        let mut st = c.prepare(&format!(
            "SELECT {ACOLS} FROM {AFROM} WHERE (?1 IS NULL OR a.provider = ?1) ORDER BY a.connected_at, a.id"
        ))?;
        let v = st
            .query_map([provider], account_row)?
            .collect::<std::result::Result<_, _>>()?;
        v
    };
    base.into_iter().map(|a| enrich(s, a)).collect()
}

/// Jeton d'un compte, pour appeler le fournisseur. Jamais renvoyé à l'interface.
pub fn token(s: &Session, id: &str) -> Result<SecretValue> {
    Ok(active_access_material(s, id)?.0)
}

struct ActiveCredRow {
    auth_kind: String,
    secret_id: Option<String>,
    expires_at: Option<String>,
    refresh_sid: Option<String>,
    cred_id: Option<String>,
}

/// Matériel d'accès actif d'un compte : `(access_token, expires_at, auth_kind, has_refresh_token)`.
pub fn active_access_material(
    s: &Session,
    id: &str,
) -> Result<(SecretValue, Option<String>, AuthKind, bool)> {
    let row: Option<ActiveCredRow> = s
        .conn
        .lock()
        .query_row(
            "SELECT a.auth_kind, COALESCE(oc.access_secret_id, a.secret_id), COALESCE(oc.expires_at, a.expires_at), oc.refresh_secret_id, oc.id
             FROM external_accounts a
             LEFT JOIN oauth_credentials oc ON oc.id = a.active_credential_id AND oc.is_active = 1
             WHERE a.id=?1",
            [id],
            |r| {
                Ok(ActiveCredRow {
                    auth_kind: r.get(0)?,
                    secret_id: r.get(1)?,
                    expires_at: r.get(2)?,
                    refresh_sid: r.get(3)?,
                    cred_id: r.get(4)?,
                })
            },
        )
        .optional()?;
    let ActiveCredRow {
        auth_kind: kind_raw,
        secret_id,
        expires_at,
        refresh_sid,
        cred_id,
    } = row.ok_or_else(|| CoreError::NotFound("compte".into()))?;
    let auth_kind = if kind_raw == "oauth" {
        AuthKind::Oauth
    } else {
        AuthKind::Pat
    };
    if auth_kind == AuthKind::Oauth && cred_id.is_none() {
        return Err(CoreError::Forbidden(
            "Autorisation OAuth requise sur cet appareil".into(),
        ));
    }
    let sid = secret_id.ok_or_else(|| CoreError::NotFound("jeton du compte (supprimé)".into()))?;
    let tok = s
        .secrets
        .get(&sid)?
        .ok_or_else(|| CoreError::NotFound("jeton du compte".into()))?;
    Ok((tok, expires_at, auth_kind, refresh_sid.is_some()))
}

/// Renvoie le `refresh_token` actif et l'identifiant du credential courant si disponibles.
pub fn oauth_refresh_material(s: &Session, id: &str) -> Result<Option<(SecretValue, String)>> {
    let row: Option<(Option<String>, Option<String>)> = s
        .conn
        .lock()
        .query_row(
            "SELECT oc.refresh_secret_id, oc.id FROM external_accounts a
             JOIN oauth_credentials oc ON oc.id = a.active_credential_id AND oc.is_active = 1
             WHERE a.id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((Some(rsid), Some(cred_id))) = row else {
        return Ok(None);
    };
    let Some(val) = s.secrets.get(&rsid)? else {
        return Ok(None);
    };
    Ok(Some((val, cred_id)))
}

/// Renvoie les jetons locaux (access/refresh) avant suppression pour tentative de révocation distante.
pub fn revocation_tokens(s: &Session, id: &str) -> Result<Vec<SecretValue>> {
    let ids = {
        let c = s.conn.lock();
        account_oauth_secret_ids(&c, id)?
    };
    let mut out = Vec::new();
    for sid in ids {
        if let Some(v) = s.secrets.get(&sid)? {
            out.push(v);
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------- découverte

/// Enregistre ce que le compte voit chez le fournisseur. Organisations et projets sont
/// dédupliqués globalement ; les liens de CE compte qui n'existent plus sont retirés.
pub fn record_discovery(s: &Session, account_id: &str, d: &Discovery) -> Result<Account> {
    let (provider, auth_kind_raw, scopes_raw, allowed_refs_raw): (
        String,
        String,
        String,
        Option<String>,
    ) = s
        .conn
        .lock()
        .query_row(
            "SELECT a.provider, a.auth_kind, a.scopes, oc.allowed_project_refs
             FROM external_accounts a
             LEFT JOIN oauth_credentials oc ON oc.id = a.active_credential_id AND oc.is_active = 1
             WHERE a.id=?1",
            [account_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound("compte".into()))?;
    if d.organizations.len() > 500 || d.projects.len() > 5000 {
        return Err(CoreError::Validation(
            "réponse du fournisseur trop volumineuse".into(),
        ));
    }
    let scopes: Vec<String> = serde_json::from_str(&scopes_raw).unwrap_or_default();
    let allowed_refs: Option<Vec<String>> = allowed_refs_raw
        .as_deref()
        .and_then(|x| serde_json::from_str(x).ok());
    let base_perms = if auth_kind_raw == "oauth" {
        if scopes.is_empty() {
            vec!["oauth".to_owned()]
        } else {
            scopes
        }
    } else {
        vec!["pat:full".to_owned()]
    };
    let perms_json = serde_json::to_string(&base_perms)?;
    let now = now_rfc3339();
    {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        let mut seen: Vec<String> = Vec::new();
        for o in &d.organizations {
            let oid = upsert_org(
                &tx,
                &provider,
                &short(&o.external_id, 128),
                &short(&o.name, 200),
                &now,
            )?;
            let link = format!("{account_id}:org:{oid}");
            tx.execute(
                "INSERT INTO provider_connections(id, account_id, organization_id, project_id, permissions, seen_at)
                 VALUES (?1,?2,?3,NULL,?4,?5)
                 ON CONFLICT(id) DO UPDATE SET permissions=excluded.permissions, seen_at=excluded.seen_at",
                params![link, account_id, oid, perms_json, now],
            )?;
            seen.push(link);
        }
        for p in &d.projects {
            if let Some(refs) = &allowed_refs {
                if !refs.iter().any(|r| r == &p.external_ref) {
                    continue;
                }
            }
            let org_id: Option<String> = match &p.organization_external_id {
                Some(e) => tx
                    .query_row(
                        "SELECT id FROM organizations WHERE provider=?1 AND external_id=?2",
                        params![provider, e],
                        |r| r.get(0),
                    )
                    .optional()?,
                None => None,
            };
            let pid = upsert_project(&tx, &provider, p, org_id.as_deref(), &now)?;
            let link = format!("{account_id}:project:{pid}");
            tx.execute(
                "INSERT INTO provider_connections(id, account_id, organization_id, project_id, permissions, seen_at)
                 VALUES (?1,?2,NULL,?3,?4,?5)
                 ON CONFLICT(id) DO UPDATE SET permissions=excluded.permissions, seen_at=excluded.seen_at",
                params![link, account_id, pid, perms_json, now],
            )?;
            seen.push(link);
        }
        // Retire les liens de ce compte qui n'ont pas été revus (accès retiré chez le fournisseur).
        let stale: Vec<String> = {
            let mut st = tx.prepare("SELECT id FROM provider_connections WHERE account_id=?1")?;
            let all: Vec<String> = st
                .query_map([account_id], |r| r.get(0))?
                .collect::<std::result::Result<_, _>>()?;
            all.into_iter().filter(|l| !seen.contains(l)).collect()
        };
        for l in &stale {
            tx.execute("DELETE FROM provider_connections WHERE id=?1", [l])?;
        }
        if let Some(i) = &d.identity {
            let src = d.identity_source.as_deref().unwrap_or("oauth_profile");
            tx.execute(
                "UPDATE external_identities
                 SET email=COALESCE(?2, email),
                     display_name=COALESCE(?3, display_name),
                     identity_source=CASE WHEN identity_source='token_hmac' THEN ?4 ELSE identity_source END,
                     verified_at=?5
                 WHERE account_id=?1",
                params![
                    account_id,
                    i.email.as_deref().map(|e| short(e, 254)),
                    i.display_name.as_deref().map(|n| short(n, 120)),
                    short(src, 40),
                    now
                ],
            )?;
        }
        tx.execute(
            "UPDATE external_accounts SET status='active', status_detail=NULL, last_checked_at=?2 WHERE id=?1",
            params![account_id, now],
        )?;
        tx.commit()?;
    }
    s.audit(
        "account.refresh",
        account_id,
        &serde_json::json!({"organizations": d.organizations.len(), "projects": d.projects.len()}),
        "ok",
    )?;
    get(s, account_id)
}

fn upsert_org(
    tx: &rusqlite::Transaction<'_>,
    provider: &str,
    external_id: &str,
    name: &str,
    now: &str,
) -> Result<String> {
    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM organizations WHERE provider=?1 AND external_id=?2",
            params![provider, external_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(match existing {
        Some(id) => {
            tx.execute(
                "UPDATE organizations SET name=?2, updated_at=?3 WHERE id=?1",
                params![id, name, now],
            )?;
            id
        }
        None => {
            let id = new_id();
            tx.execute(
                "INSERT INTO organizations(id, provider, external_id, name, updated_at) VALUES (?1,?2,?3,?4,?5)",
                params![id, provider, external_id, name, now],
            )?;
            id
        }
    })
}

fn upsert_project(
    tx: &rusqlite::Transaction<'_>,
    provider: &str,
    p: &DiscoveredProject,
    org_id: Option<&str>,
    now: &str,
) -> Result<String> {
    let r = short(&p.external_ref, 128);
    if r.is_empty() {
        return Err(CoreError::Validation("projet sans référence".into()));
    }
    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM external_projects WHERE provider=?1 AND external_ref=?2",
            params![provider, r],
            |row| row.get(0),
        )
        .optional()?;
    let name = short(&p.name, 200);
    let region = p.region.as_deref().map(|x| short(x, 64));
    let status = p.status.as_deref().map(|x| short(x, 64));
    Ok(match existing {
        Some(id) => {
            tx.execute(
                "UPDATE external_projects SET name=?2, organization_id=COALESCE(?3, organization_id),
                   region=COALESCE(?4, region), status=COALESCE(?5, status), updated_at=?6 WHERE id=?1",
                params![id, name, org_id, region, status, now],
            )?;
            id
        }
        None => {
            let id = new_id();
            tx.execute(
                "INSERT INTO external_projects(id, provider, external_ref, name, organization_id, region, status, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                params![id, provider, r, name, org_id, region, status, now],
            )?;
            id
        }
    })
}

// ---------------------------------------------------------------------------- état et gestion

/// Marque un compte en erreur, expiré ou révoqué (ex. 401 chez le fournisseur). Les autres
/// comptes ne sont pas touchés.
pub fn set_status(
    s: &Session,
    id: &str,
    status: AccountStatus,
    detail: Option<&str>,
) -> Result<()> {
    let n = s.conn.lock().execute(
        "UPDATE external_accounts SET status=?2, status_detail=?3, last_checked_at=?4 WHERE id=?1",
        params![
            id,
            status.as_str(),
            detail.map(|d| short(d, 300)),
            now_rfc3339()
        ],
    )?;
    if n == 0 {
        return Err(CoreError::NotFound("compte".into()));
    }
    if status != AccountStatus::Active {
        s.audit(
            "account.status",
            id,
            &serde_json::json!({"status": status.as_str()}),
            status.as_str(),
        )?;
    }
    Ok(())
}

pub fn rename(s: &Session, id: &str, label: &str) -> Result<Account> {
    let label = clean_label(label)?;
    let n = s.conn.lock().execute(
        "UPDATE external_accounts SET label=?2 WHERE id=?1",
        params![id, label],
    )?;
    if n == 0 {
        return Err(CoreError::NotFound("compte".into()));
    }
    get(s, id)
}

/// Remplace le jeton d'un compte (renouvellement PAT) en vérifiant que l'identité est la même.
pub fn renew(s: &Session, id: &str, token: &SecretValue, identity: &Identity) -> Result<Account> {
    validate_token(token)?;
    validate_identity(identity)?;
    let a = get(s, id)?;
    if let Some(cur) = &a.identity {
        if cur.external_id != identity.external_id && !cur.external_id.starts_with("token:") {
            return Err(CoreError::Conflict(
                "ce jeton appartient à une autre identité que ce compte".into(),
            ));
        }
    }
    if let Some((other, _)) = find_by_identity(s, &a.provider, &identity.external_id)? {
        if other != id {
            return Err(CoreError::Conflict(
                "ce jeton correspond déjà à un autre compte connecté".into(),
            ));
        }
    }
    let old_oauth_secrets = {
        let c = s.conn.lock();
        account_oauth_secret_ids(&c, id)?
    };
    let sid = format!("account:{id}");
    let cred_id = new_id();
    let now = now_rfc3339();
    keys::register_global(
        s,
        &sid,
        &a.provider,
        &format!("Compte {} · {}", a.provider, a.label),
        token,
        a.provider == "supabase",
        "[]",
    )?;
    let id_src = if identity.external_id.starts_with("token:") {
        "token_hmac"
    } else {
        "oauth_profile"
    };
    {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute(
            "UPDATE oauth_credentials SET is_active=0, revoked_at=COALESCE(revoked_at,?2) WHERE account_id=?1 AND is_active=1",
            params![id, now],
        )?;
        tx.execute(
            "INSERT INTO oauth_credentials(id, account_id, provider, auth_method, access_secret_id, refresh_secret_id, token_type, granted_scopes, issued_at, is_active)
             VALUES (?1,?2,?3,'pat',?4,NULL,'Bearer','[]',?5,1)",
            params![cred_id, id, a.provider, sid, now],
        )?;
        tx.execute(
            "UPDATE external_accounts SET auth_kind='pat', secret_id=?2, active_credential_id=?3, status='active', status_detail=NULL, expires_at=NULL WHERE id=?1",
            params![id, sid, cred_id],
        )?;
        tx.execute(
            "UPDATE external_identities SET external_id=?2, identity_source=?3, verified_at=?4 WHERE account_id=?1",
            params![id, identity.external_id, id_src, now],
        )?;
        tx.commit()?;
    }
    let stale: Vec<String> = old_oauth_secrets
        .into_iter()
        .filter(|x| x != &sid)
        .collect();
    cleanup_secret_ids(s, &stale);
    s.audit(
        "account.renew",
        id,
        &serde_json::json!({"provider": a.provider, "auth": "pat"}),
        "ok",
    )?;
    get(s, id)
}

/// Renouvelle ou remplace l'accès d'un compte existant via OAuth 2.1 + PKCE.
/// Protège contre les connexions croisées : si le compte avait déjà une identité OAuth stable,
/// une identité différente est refusée.
pub fn renew_oauth(
    s: &Session,
    id: &str,
    grant: &OAuthGrant,
    identity: &Identity,
    identity_source: &str,
) -> Result<Account> {
    validate_token(&grant.access_token)?;
    if let Some(rf) = &grant.refresh_token {
        validate_token(rf)?;
    }
    validate_identity(identity)?;
    let a = get(s, id)?;
    if let Some(cur) = &a.identity {
        if cur.external_id != identity.external_id && !cur.external_id.starts_with("token:") {
            return Err(CoreError::Conflict(
                "ce compte OAuth appartient à une autre identité externe que celle attendue".into(),
            ));
        }
    }
    if let Some((other, _)) = find_by_identity(s, &a.provider, &identity.external_id)? {
        if other != id {
            return Err(CoreError::Conflict(
                "cette identité correspond déjà à un autre compte connecté".into(),
            ));
        }
    }
    let old_secrets = {
        let c = s.conn.lock();
        let mut v = account_oauth_secret_ids(&c, id)?;
        if let Ok(Some(old_sid)) = c
            .query_row(
                "SELECT secret_id FROM external_accounts WHERE id=?1",
                [id],
                |r| r.get::<_, Option<String>>(0),
            )
            .optional()
            .map(Option::flatten)
        {
            v.push(old_sid);
        }
        v
    };
    let cred_id = new_id();
    let access_secret_id = format!("oauth:acc:{cred_id}");
    let scopes_json = serde_json::to_string(&grant.scopes)?;
    let refs_json = grant
        .allowed_project_refs
        .as_ref()
        .map(serde_json::to_string)
        .transpose()?;
    keys::register_global(
        s,
        &access_secret_id,
        &a.provider,
        &format!("OAuth {} · {}", a.provider, a.label),
        &grant.access_token,
        false,
        &scopes_json,
    )?;
    let refresh_secret_id = match &grant.refresh_token {
        Some(rf) => {
            let rsid = format!("oauth:ref:{cred_id}");
            if let Err(e) = keys::register_global(
                s,
                &rsid,
                &a.provider,
                &format!("OAuth Refresh {} · {}", a.provider, a.label),
                rf,
                false,
                &scopes_json,
            ) {
                cleanup_secret_ids(s, &[access_secret_id]);
                return Err(e);
            }
            Some(rsid)
        }
        None => None,
    };
    let now = now_rfc3339();
    let mut created_secrets = vec![access_secret_id.clone()];
    if let Some(r) = &refresh_secret_id {
        created_secrets.push(r.clone());
    }
    let res = (|| -> Result<()> {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute(
            "UPDATE oauth_credentials SET is_active=0, revoked_at=COALESCE(revoked_at,?2) WHERE account_id=?1 AND is_active=1",
            params![id, now],
        )?;
        tx.execute(
            "INSERT INTO oauth_credentials(id, account_id, provider, auth_method, access_secret_id, refresh_secret_id, token_type, granted_scopes, allowed_project_refs, issued_at, expires_at, is_active)
             VALUES (?1,?2,?3,'oauth_pkce',?4,?5,?6,?7,?8,?9,?10,1)",
            params![
                cred_id,
                id,
                a.provider,
                access_secret_id,
                refresh_secret_id,
                short(&grant.token_type, 32),
                scopes_json,
                refs_json,
                now,
                grant.expires_at
            ],
        )?;
        tx.execute(
            "UPDATE external_accounts SET auth_kind='oauth', secret_id=?2, active_credential_id=?3, status='active', status_detail=NULL, scopes=?4, expires_at=?5, last_checked_at=?6 WHERE id=?1",
            params![id, access_secret_id, cred_id, scopes_json, grant.expires_at, now],
        )?;
        tx.execute(
            "UPDATE external_identities
             SET external_id=?2,
                 email=COALESCE(?3, email),
                 display_name=COALESCE(?4, display_name),
                 identity_source=?5,
                 verified_at=?6
             WHERE account_id=?1",
            params![
                id,
                identity.external_id,
                identity.email.as_deref().map(|e| short(e, 254)),
                identity.display_name.as_deref().map(|n| short(n, 120)),
                short(identity_source, 40),
                now
            ],
        )?;
        tx.commit()?;
        Ok(())
    })();
    if let Err(e) = res {
        cleanup_secret_ids(s, &created_secrets);
        return Err(e);
    }
    let stale: Vec<String> = old_secrets
        .into_iter()
        .filter(|x| {
            !created_secrets.contains(x) && (x.starts_with("oauth:") || x.starts_with("account:"))
        })
        .collect();
    cleanup_secret_ids(s, &stale);
    s.audit(
        "account.renew",
        id,
        &serde_json::json!({"provider": a.provider, "auth": "oauth"}),
        "ok",
    )?;
    get(s, id)
}

/// Applique le résultat d'un rafraîchissement OAuth (rotation atomique du couple access/refresh).
pub fn apply_oauth_refresh(s: &Session, id: &str, grant: &OAuthGrant) -> Result<Account> {
    validate_token(&grant.access_token)?;
    if let Some(rf) = &grant.refresh_token {
        validate_token(rf)?;
    }
    let a = get(s, id)?;
    let (old_cred_id, old_access_sid, old_refresh_sid): (String, Option<String>, Option<String>) =
        s.conn
            .lock()
            .query_row(
                "SELECT oc.id, oc.access_secret_id, oc.refresh_secret_id
             FROM external_accounts a
             JOIN oauth_credentials oc ON oc.id = a.active_credential_id AND oc.is_active = 1
             WHERE a.id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
            .ok_or_else(|| CoreError::NotFound("credential OAuth actif".into()))?;
    let new_cred_id = new_id();
    let access_secret_id = format!("oauth:acc:{new_cred_id}");
    let scopes_json = if grant.scopes.is_empty() {
        serde_json::to_string(&a.scopes)?
    } else {
        serde_json::to_string(&grant.scopes)?
    };
    let refs_json = grant
        .allowed_project_refs
        .as_ref()
        .or(a.allowed_project_refs.as_ref())
        .map(serde_json::to_string)
        .transpose()?;
    keys::register_global(
        s,
        &access_secret_id,
        &a.provider,
        &format!("OAuth {} · {}", a.provider, a.label),
        &grant.access_token,
        false,
        &scopes_json,
    )?;
    let mut created_secrets = vec![access_secret_id.clone()];
    let (refresh_secret_id, keep_old_refresh) = match &grant.refresh_token {
        Some(rf) => {
            let rsid = format!("oauth:ref:{new_cred_id}");
            if let Err(e) = keys::register_global(
                s,
                &rsid,
                &a.provider,
                &format!("OAuth Refresh {} · {}", a.provider, a.label),
                rf,
                false,
                &scopes_json,
            ) {
                cleanup_secret_ids(s, &[access_secret_id]);
                return Err(e);
            }
            created_secrets.push(rsid.clone());
            (Some(rsid), false)
        }
        None => (old_refresh_sid.clone(), true),
    };
    let now = now_rfc3339();
    let res = (|| -> Result<()> {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute(
            "UPDATE oauth_credentials SET is_active=0 WHERE id=?1",
            [&old_cred_id],
        )?;
        tx.execute(
            "INSERT INTO oauth_credentials(id, account_id, provider, auth_method, access_secret_id, refresh_secret_id, token_type, granted_scopes, allowed_project_refs, issued_at, expires_at, last_refreshed_at, is_active)
             VALUES (?1,?2,?3,'oauth_pkce',?4,?5,?6,?7,?8,?9,?10,?9,1)",
            params![
                new_cred_id,
                id,
                a.provider,
                access_secret_id,
                refresh_secret_id,
                short(&grant.token_type, 32),
                scopes_json,
                refs_json,
                now,
                grant.expires_at
            ],
        )?;
        tx.execute(
            "UPDATE external_accounts SET secret_id=?2, active_credential_id=?3, status='active', status_detail=NULL, scopes=?4, expires_at=?5, last_checked_at=?6 WHERE id=?1",
            params![id, access_secret_id, new_cred_id, scopes_json, grant.expires_at, now],
        )?;
        tx.commit()?;
        Ok(())
    })();
    if let Err(e) = res {
        cleanup_secret_ids(s, &created_secrets);
        return Err(e);
    }
    let mut to_remove = Vec::new();
    if let Some(old_a) = old_access_sid {
        to_remove.push(old_a);
    }
    if !keep_old_refresh {
        if let Some(old_r) = old_refresh_sid {
            to_remove.push(old_r);
        }
    }
    cleanup_secret_ids(s, &to_remove);
    s.audit(
        "account.refresh_token",
        id,
        &serde_json::json!({"provider": a.provider, "rotated_refresh": !keep_old_refresh}),
        "ok",
    )?;
    get(s, id)
}

/// Marque le credential actif comme révoqué (ex. `invalid_grant` ou `401`).
pub fn mark_credential_revoked(s: &Session, id: &str, reason: &str) -> Result<()> {
    let now = now_rfc3339();
    {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute(
            "UPDATE oauth_credentials SET is_active=0, revoked_at=COALESCE(revoked_at,?2) WHERE account_id=?1 AND is_active=1",
            params![id, now],
        )?;
        let n = tx.execute(
            "UPDATE external_accounts SET status='revoked', status_detail=?2, last_checked_at=?3 WHERE id=?1",
            params![id, short(reason, 300), now],
        )?;
        if n == 0 {
            return Err(CoreError::NotFound("compte".into()));
        }
        tx.commit()?;
    }
    s.audit(
        "account.revoke",
        id,
        &serde_json::json!({"reason": short(reason, 120)}),
        "revoked",
    )
}

/// Déconnecte UN compte : supprime son jeton et ses liens. Les applications qui l'utilisaient
/// gardent leur projet mais n'ont plus de compte source. Ré-authentification requise.
pub fn disconnect(s: &Session, id: &str) -> Result<()> {
    s.ensure_recent_reauth()?;
    let a = get(s, id)?;
    let (secret_id, oauth_secrets): (Option<String>, Vec<String>) = {
        let c = s.conn.lock();
        let sid = c.query_row(
            "SELECT secret_id FROM external_accounts WHERE id=?1",
            [id],
            |r| r.get(0),
        )?;
        let oids = account_oauth_secret_ids(&c, id)?;
        (sid, oids)
    };
    let mut owned: Vec<String> = oauth_secrets
        .into_iter()
        .filter(|x| x.starts_with("oauth:") || x.starts_with("account:"))
        .collect();
    if let Some(sid) = secret_id.filter(|x| x.starts_with("account:") || x.starts_with("oauth:")) {
        if !owned.contains(&sid) {
            owned.push(sid);
        }
    }
    {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        tx.execute("DELETE FROM external_accounts WHERE id=?1", [id])?;
        for sid in &owned {
            tx.execute("DELETE FROM secrets_meta WHERE id=?1", [sid])?;
        }
        tx.commit()?;
    }
    for sid in &owned {
        s.secrets.delete(sid)?;
    }
    s.audit(
        "account.disconnect",
        id,
        &serde_json::json!({"provider": a.provider, "apps": a.apps.len()}),
        "ok",
    )
}

// ---------------------------------------------------------------------------- projets et applications

pub fn projects(s: &Session, account_id: Option<&str>) -> Result<Vec<ProjectView>> {
    let c = s.conn.lock();
    let mut st = c.prepare(
        "SELECT p.id, p.provider, p.external_ref, p.name, p.region, p.status, p.updated_at, o.id, o.external_id, o.name
         FROM external_projects p LEFT JOIN organizations o ON o.id = p.organization_id
         WHERE ?1 IS NULL OR EXISTS (SELECT 1 FROM provider_connections pc WHERE pc.project_id = p.id AND pc.account_id = ?1)
         ORDER BY p.name, p.external_ref",
    )?;
    let mut out: Vec<ProjectView> = st
        .query_map([account_id], |r| {
            Ok(ProjectView {
                id: r.get(0)?,
                provider: r.get(1)?,
                external_ref: r.get(2)?,
                name: r.get(3)?,
                region: r.get(4)?,
                status: r.get(5)?,
                updated_at: r.get(6)?,
                organization: match r.get::<_, Option<String>>(7)? {
                    Some(id) => Some(OrgRef {
                        id,
                        external_id: r.get(8)?,
                        name: r.get(9)?,
                    }),
                    None => None,
                },
                accounts: Vec::new(),
                account_accesses: Vec::new(),
                apps: Vec::new(),
            })
        })?
        .collect::<std::result::Result<_, _>>()?;
    let mut acc = c.prepare(
        "SELECT a.id, a.label, a.auth_kind, a.status, pc.permissions
         FROM provider_connections pc JOIN external_accounts a ON a.id = pc.account_id
         WHERE pc.project_id=?1 ORDER BY a.label",
    )?;
    let mut apps = c.prepare(
        "SELECT ap.id, ap.name FROM application_connections ac JOIN apps ap ON ap.id = ac.app_id
         WHERE ac.project_id=?1 ORDER BY ap.name",
    )?;
    for p in &mut out {
        p.account_accesses = acc
            .query_map([&p.id], |r| {
                let kind: String = r.get(2)?;
                let st: String = r.get(3)?;
                let perms: String = r.get(4)?;
                Ok(ProjectAccountAccess {
                    account_id: r.get(0)?,
                    label: r.get(1)?,
                    auth_kind: if kind == "oauth" {
                        AuthKind::Oauth
                    } else {
                        AuthKind::Pat
                    },
                    status: AccountStatus::parse(&st),
                    permissions: serde_json::from_str(&perms).unwrap_or_default(),
                })
            })?
            .collect::<std::result::Result<_, _>>()?;
        p.accounts = p
            .account_accesses
            .iter()
            .map(|a| (a.account_id.clone(), a.label.clone()))
            .collect();
        p.apps = apps
            .query_map([&p.id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<std::result::Result<_, _>>()?;
    }
    Ok(out)
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct AppConnection {
    pub id: String,
    pub app_id: String,
    pub provider: String,
    pub project: ProjectView,
    pub account: Option<(String, String)>,
    pub account_email: Option<String>,
    pub account_auth_kind: Option<AuthKind>,
    pub account_status: Option<AccountStatus>,
    pub account_last_checked_at: Option<String>,
    pub account_expires_at: Option<String>,
    pub connector_id: Option<String>,
}

/// Associe (ou change) le projet et le compte source d'une application pour un fournisseur.
/// Le compte doit voir le projet. Une application peut utiliser un compte différent par fournisseur.
pub fn link_app(
    s: &Session,
    app_id: &str,
    project_id: &str,
    account_id: Option<&str>,
) -> Result<AppConnection> {
    crate::apps::get(s, app_id)?;
    let (provider, external_ref): (String, String) = s
        .conn
        .lock()
        .query_row(
            "SELECT provider, external_ref FROM external_projects WHERE id=?1",
            [project_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound("projet".into()))?;
    if let Some(a) = account_id {
        let sees: bool = s.conn.lock().query_row(
            "SELECT EXISTS(SELECT 1 FROM provider_connections WHERE account_id=?1 AND project_id=?2)",
            params![a, project_id],
            |r| r.get(0),
        )?;
        if !sees {
            return Err(CoreError::Validation(
                "ce compte n'a pas accès à ce projet".into(),
            ));
        }
    }
    let now = now_rfc3339();
    {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        let existing_conn_id: Option<String> = tx
            .query_row(
                "SELECT connector_id FROM application_connections WHERE app_id=?1 AND provider=?2",
                params![app_id, provider],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        let mut conn_id = existing_conn_id;
        if provider == "supabase" {
            // Met à jour ou crée le connecteur de gestion (mode = management) pour la Fiche Appli.
            if conn_id.is_none() {
                let mut st = tx.prepare(
                    "SELECT id, config FROM connectors WHERE app_id=?1 AND provider='supabase'",
                )?;
                let found: Vec<(String, String)> = st
                    .query_map([app_id], |r| Ok((r.get(0)?, r.get(1)?)))?
                    .collect::<std::result::Result<_, _>>()?;
                for (cid, cfg_str) in found {
                    let v: serde_json::Value = serde_json::from_str(&cfg_str).unwrap_or_default();
                    if v["mode"].as_str().unwrap_or("management") == "management" {
                        conn_id = Some(cid);
                        break;
                    }
                }
            }
            if let Some(cid) = &conn_id {
                let cfg_str: Option<String> = tx
                    .query_row("SELECT config FROM connectors WHERE id=?1", [cid], |r| {
                        r.get(0)
                    })
                    .optional()?;
                let mut v: serde_json::Value = cfg_str
                    .as_deref()
                    .and_then(|s| serde_json::from_str(s).ok())
                    .unwrap_or_else(|| serde_json::json!({}));
                v["project_ref"] = serde_json::Value::String(external_ref.clone());
                v["mode"] = serde_json::Value::String("management".into());
                tx.execute(
                    "UPDATE connectors SET config=?2 WHERE id=?1",
                    params![cid, v.to_string()],
                )?;
            } else {
                let cid = new_id();
                let cfg = serde_json::json!({
                    "project_ref": external_ref,
                    "mode": "management"
                });
                tx.execute(
                    "INSERT INTO connectors(id, app_id, provider, category, config, secret_id, last_test_at, last_test_ok, detected_permissions, created_at)
                     VALUES (?1,?2,'supabase','database',?3,NULL,NULL,NULL,'[]',?4)",
                    params![cid, app_id, cfg.to_string(), now],
                )?;
                conn_id = Some(cid);
            }
        }
        tx.execute(
            "INSERT INTO application_connections(id, app_id, provider, project_id, account_id, connector_id, created_at, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?7)
             ON CONFLICT(app_id, provider) DO UPDATE SET project_id=excluded.project_id,
               account_id=excluded.account_id,
               connector_id=COALESCE(excluded.connector_id, application_connections.connector_id),
               updated_at=excluded.updated_at",
            params![new_id(), app_id, provider, project_id, account_id, conn_id, now],
        )?;
        tx.commit()?;
    }
    s.audit(
        "app.link",
        app_id,
        &serde_json::json!({"provider": provider, "project": project_id, "account_id": account_id}),
        "ok",
    )?;
    app_connection(s, app_id, &provider)?.ok_or_else(|| CoreError::NotFound("rattachement".into()))
}

pub fn app_connection(s: &Session, app_id: &str, provider: &str) -> Result<Option<AppConnection>> {
    let row: Option<(String, String, Option<String>, Option<String>)> = s
        .conn
        .lock()
        .query_row(
            "SELECT id, project_id, account_id, connector_id FROM application_connections WHERE app_id=?1 AND provider=?2",
            params![app_id, provider],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    let Some((id, project_id, account_id, connector_id)) = row else {
        return Ok(None);
    };
    let project = projects(s, None)?
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| CoreError::NotFound("projet".into()))?;
    let acc_detail = match account_id {
        Some(a) => {
            let mut list_acc = list(s, None)?;
            list_acc.retain(|x| x.id == a);
            list_acc.into_iter().next()
        }
        None => None,
    };
    let account = acc_detail.as_ref().map(|a| (a.id.clone(), a.label.clone()));
    Ok(Some(AppConnection {
        id,
        app_id: app_id.to_owned(),
        provider: provider.to_owned(),
        project,
        account,
        account_email: acc_detail
            .as_ref()
            .and_then(|a| a.identity.as_ref()?.email.clone()),
        account_auth_kind: acc_detail.as_ref().map(|a| a.auth_kind),
        account_status: acc_detail.as_ref().map(|a| a.status),
        account_last_checked_at: acc_detail.as_ref().and_then(|a| a.last_checked_at.clone()),
        account_expires_at: acc_detail.as_ref().and_then(|a| a.expires_at.clone()),
        connector_id,
    }))
}

pub fn unlink_app(s: &Session, app_id: &str, provider: &str) -> Result<()> {
    {
        let mut c = s.conn.lock();
        let tx = c.transaction()?;
        let cid: Option<String> = tx
            .query_row(
                "SELECT connector_id FROM application_connections WHERE app_id=?1 AND provider=?2",
                params![app_id, provider],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        tx.execute(
            "DELETE FROM application_connections WHERE app_id=?1 AND provider=?2",
            params![app_id, provider],
        )?;
        if let Some(conn_id) = cid {
            tx.execute(
                "DELETE FROM connectors WHERE id=?1 AND secret_id IS NULL",
                [conn_id],
            )?;
        }
        tx.commit()?;
    }
    s.audit(
        "app.unlink",
        app_id,
        &serde_json::json!({"provider": provider}),
        "ok",
    )
}

// ---------------------------------------------------------------------------- reprise de l'existant

/// Rattache les connecteurs Supabase existants (un jeton personnel par application) au modèle
/// multi-comptes, sans rien supprimer. Idempotent : un connecteur déjà rattaché est ignoré.
/// Renvoie le nombre de comptes créés.
pub fn import_legacy_supabase(s: &Session) -> Result<usize> {
    let rows: Vec<(String, String, String, String, String)> = {
        let c = s.conn.lock();
        let mut st = c.prepare(
            "SELECT cn.id, cn.app_id, ap.name, cn.config, cn.secret_id FROM connectors cn JOIN apps ap ON ap.id = cn.app_id
             WHERE cn.provider='supabase' AND cn.secret_id IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM application_connections ac WHERE ac.connector_id = cn.id)",
        )?;
        let v = st
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<std::result::Result<_, _>>()?;
        v
    };
    let mut created = 0;
    for (connector_id, app_id, app_name, config, secret_id) in rows {
        let cfg: serde_json::Value = serde_json::from_str(&config).unwrap_or_default();
        if cfg["mode"].as_str().unwrap_or("management") != "management" {
            continue; // clé service_role : une clé de projet, pas un compte
        }
        let Some(project_ref) = cfg["project_ref"].as_str().map(str::to_owned) else {
            continue;
        };
        let Some(value) = s.secrets.get(&secret_id)? else {
            continue;
        };
        let ext = token_identity(s, &value);
        let now = now_rfc3339();
        let account_id = match find_by_identity(s, "supabase", &ext)? {
            Some((id, _)) => id,
            None => {
                let id = new_id();
                let cred_id = format!("cred:{id}");
                let mut c = s.conn.lock();
                let tx = c.transaction()?;
                tx.execute(
                    "INSERT INTO external_accounts(id, provider, label, auth_kind, secret_id, active_credential_id, status, connected_at)
                     VALUES (?1,'supabase',?2,'pat',?3,?4,'active',?5)",
                    params![id, format!("Jeton de {}", short(&app_name, 60)), secret_id, cred_id, now],
                )?;
                tx.execute(
                    "INSERT INTO external_identities(account_id, provider, external_id, identity_source, verified_at) VALUES (?1,'supabase',?2,'token_hmac',?3)",
                    params![id, ext, now],
                )?;
                tx.execute(
                    "INSERT INTO oauth_credentials(id, account_id, provider, auth_method, access_secret_id, token_type, granted_scopes, issued_at, is_active)
                     VALUES (?1,?2,'supabase','pat',?3,'Bearer','[]',?4,1)",
                    params![cred_id, id, secret_id, now],
                )?;
                tx.commit()?;
                created += 1;
                id
            }
        };
        let pid = {
            let mut c = s.conn.lock();
            let tx = c.transaction()?;
            let pid = upsert_project(
                &tx,
                "supabase",
                &DiscoveredProject {
                    external_ref: project_ref.clone(),
                    name: project_ref,
                    organization_external_id: None,
                    region: None,
                    status: None,
                },
                None,
                &now,
            )?;
            tx.execute(
                "INSERT INTO provider_connections(id, account_id, organization_id, project_id, seen_at)
                 VALUES (?1,?2,NULL,?3,?4) ON CONFLICT(id) DO NOTHING",
                params![format!("{account_id}:project:{pid}"), account_id, pid, now],
            )?;
            tx.execute(
                "INSERT INTO application_connections(id, app_id, provider, project_id, account_id, connector_id, created_at, updated_at)
                 VALUES (?1,?2,'supabase',?3,?4,?5,?6,?6)
                 ON CONFLICT(app_id, provider) DO UPDATE SET connector_id=COALESCE(application_connections.connector_id, excluded.connector_id)",
                params![new_id(), app_id, pid, account_id, connector_id, now],
            )?;
            tx.commit()?;
            pid
        };
        let _ = pid;
    }
    if created > 0 {
        s.audit(
            "account.import",
            "",
            &serde_json::json!({"created": created}),
            "ok",
        )?;
    }
    Ok(created)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::{self, NewApp};
    use crate::vault::tests::{new_vault, PASS};

    fn ident(x: &str) -> Identity {
        Identity {
            external_id: x.into(),
            email: Some("same@example.com".into()),
            display_name: None,
        }
    }

    fn disc(orgs: &[(&str, &str)], projects: &[(&str, &str, &str)]) -> Discovery {
        Discovery {
            identity: None,
            identity_source: None,
            organizations: orgs
                .iter()
                .map(|(i, n)| DiscoveredOrg {
                    external_id: (*i).into(),
                    name: (*n).into(),
                })
                .collect(),
            projects: projects
                .iter()
                .map(|(r, n, o)| DiscoveredProject {
                    external_ref: (*r).into(),
                    name: (*n).into(),
                    organization_external_id: Some((*o).into()),
                    region: Some("eu-west-3".into()),
                    status: Some("ACTIVE_HEALTHY".into()),
                })
                .collect(),
        }
    }

    #[test]
    fn plusieurs_comptes_meme_email_et_isolation() {
        let d = tempfile::tempdir().unwrap();
        let mut v = new_vault(d.path(), false);
        let s = v.session().unwrap();
        let a = create(
            s,
            "supabase",
            "Compte A",
            AuthKind::Pat,
            &SecretValue::new("sbp_aaaa1111"),
            &ident("A"),
        )
        .unwrap();
        let b = create(
            s,
            "supabase",
            "Compte B",
            AuthKind::Pat,
            &SecretValue::new("sbp_bbbb2222"),
            &ident("B"),
        )
        .unwrap();
        assert_eq!(
            list(s, Some("supabase")).unwrap().len(),
            2,
            "deux comptes, même e-mail, coexistent"
        );
        assert_eq!(a.secret_last4.as_deref(), Some("1111"));
        // Même identité → refus, il faut renouveler.
        assert!(matches!(
            create(
                s,
                "supabase",
                "Doublon",
                AuthKind::Pat,
                &SecretValue::new("sbp_x"),
                &ident("A")
            ),
            Err(CoreError::Conflict(_))
        ));
        // Le jeton de chaque compte est le sien.
        assert_eq!(token(s, &a.id).unwrap().expose(), "sbp_aaaa1111");
        assert_eq!(token(s, &b.id).unwrap().expose(), "sbp_bbbb2222");
        // Erreur sur A : B reste actif.
        set_status(s, &a.id, AccountStatus::Revoked, Some("401")).unwrap();
        assert_eq!(get(s, &b.id).unwrap().status, AccountStatus::Active);
        // Déconnexion de A : exige la ré-authentification, ne touche pas B.
        assert!(matches!(
            disconnect(s, &a.id),
            Err(CoreError::ReauthRequired)
        ));
        v.reauth(PASS, None).unwrap();
        let s = v.session().unwrap();
        disconnect(s, &a.id).unwrap();
        assert!(
            s.secrets
                .get(&format!("account:{}", a.id))
                .unwrap()
                .is_none(),
            "jeton de A supprimé"
        );
        assert_eq!(list(s, None).unwrap().len(), 1);
        assert_eq!(token(s, &b.id).unwrap().expose(), "sbp_bbbb2222");
    }

    #[test]
    fn projets_partages_sans_doublon() {
        let d = tempfile::tempdir().unwrap();
        let v = new_vault(d.path(), false);
        let s = v.session().unwrap();
        let a = create(
            s,
            "supabase",
            "A",
            AuthKind::Pat,
            &SecretValue::new("tok-a"),
            &ident("A"),
        )
        .unwrap();
        let b = create(
            s,
            "supabase",
            "B",
            AuthKind::Pat,
            &SecretValue::new("tok-b"),
            &ident("B"),
        )
        .unwrap();
        record_discovery(
            s,
            &a.id,
            &disc(
                &[("org1", "Org 1")],
                &[("ref1", "Boutique", "org1"), ("ref2", "API", "org1")],
            ),
        )
        .unwrap();
        let b2 = record_discovery(
            s,
            &b.id,
            &disc(&[("org1", "Org 1")], &[("ref1", "Boutique", "org1")]),
        )
        .unwrap();
        assert_eq!(b2.projects_count, 1);
        let all = projects(s, None).unwrap();
        assert_eq!(all.len(), 2, "ref1 n'est stocké qu'une fois");
        let shared = all.iter().find(|p| p.external_ref == "ref1").unwrap();
        assert_eq!(
            shared.accounts.len(),
            2,
            "ref1 accessible via les deux comptes"
        );
        assert_eq!(shared.organization.as_ref().unwrap().name, "Org 1");
        // A perd l'accès à ref2 : le lien disparaît, le projet reste connu.
        let a2 = record_discovery(
            s,
            &a.id,
            &disc(&[("org1", "Org 1")], &[("ref1", "Boutique", "org1")]),
        )
        .unwrap();
        assert_eq!(a2.projects_count, 1);
        assert_eq!(projects(s, Some(&a.id)).unwrap().len(), 1);
        assert_eq!(projects(s, None).unwrap().len(), 2);
    }

    #[test]
    fn rattachement_application_et_import() {
        let d = tempfile::tempdir().unwrap();
        let v = new_vault(d.path(), false);
        let s = v.session().unwrap();
        let app = apps::create(
            s,
            &NewApp {
                name: "Boutique".into(),
                description: String::new(),
                icon: None,
                urls: vec![],
                repo: None,
                access_mode: None,
                licensing_enabled: false,
            },
        )
        .unwrap();
        // Ancien modèle : un jeton par application.
        let sec = keys::add(
            s,
            Some(&app.id),
            "global",
            "supabase",
            "SUPABASE_TOKEN",
            &SecretValue::new("sbp_legacy99"),
            None,
        )
        .unwrap();
        apps::add_connector(
            s,
            &app.id,
            "supabase",
            "database",
            &serde_json::json!({"project_ref": "abcd"}),
            Some(&sec.id),
        )
        .unwrap();
        assert_eq!(import_legacy_supabase(s).unwrap(), 1);
        assert_eq!(import_legacy_supabase(s).unwrap(), 0, "idempotent");
        let accts = list(s, None).unwrap();
        assert_eq!(accts.len(), 1);
        assert_eq!(accts[0].apps.len(), 1);
        let link = app_connection(s, &app.id, "supabase").unwrap().unwrap();
        assert_eq!(link.project.external_ref, "abcd");
        // Le même jeton ajouté à la main est reconnu comme déjà connecté.
        let ext = token_identity(s, &SecretValue::new("sbp_legacy99"));
        assert!(matches!(
            create(
                s,
                "supabase",
                "x",
                AuthKind::Pat,
                &SecretValue::new("sbp_legacy99"),
                &Identity {
                    external_id: ext,
                    email: None,
                    display_name: None
                }
            ),
            Err(CoreError::Conflict(_))
        ));
        // Un compte qui ne voit pas le projet ne peut pas être choisi comme source.
        let other = create(
            s,
            "supabase",
            "Autre",
            AuthKind::Pat,
            &SecretValue::new("tok-z"),
            &ident("Z"),
        )
        .unwrap();
        assert!(link_app(s, &app.id, &link.project.id, Some(&other.id)).is_err());
        record_discovery(
            s,
            &other.id,
            &disc(&[], &[("abcd", "Boutique prod", "orgX")]),
        )
        .unwrap();
        let l2 = link_app(s, &app.id, &link.project.id, Some(&other.id)).unwrap();
        assert_eq!(l2.account.unwrap().1, "Autre");
        assert_eq!(l2.project.name, "Boutique prod");
    }

    #[test]
    fn validations() {
        let d = tempfile::tempdir().unwrap();
        let v = new_vault(d.path(), false);
        let s = v.session().unwrap();
        assert!(create(
            s,
            "github",
            "x",
            AuthKind::Pat,
            &SecretValue::new("t"),
            &ident("1")
        )
        .is_err());
        assert!(create(
            s,
            "supabase",
            " ",
            AuthKind::Pat,
            &SecretValue::new("t"),
            &ident("1")
        )
        .is_err());
        assert!(create(
            s,
            "supabase",
            "x",
            AuthKind::Pat,
            &SecretValue::new(""),
            &ident("1")
        )
        .is_err());
        let a = create(
            s,
            "supabase",
            "x",
            AuthKind::Pat,
            &SecretValue::new("t"),
            &ident("1"),
        )
        .unwrap();
        assert_eq!(rename(s, &a.id, "  Perso  ").unwrap().label, "Perso");
        assert!(rename(s, "nope", "y").is_err());
    }

    #[test]
    fn oauth_lifecycle_rotation_cross_account_and_cleanup() {
        let d = tempfile::tempdir().unwrap();
        let mut v = new_vault(d.path(), false);
        let s = v.session().unwrap();
        let grant1 = OAuthGrant {
            access_token: SecretValue::new("sbp_oauth_acc_1111"),
            refresh_token: Some(SecretValue::new("sbp_oauth_ref_1111")),
            token_type: "Bearer".into(),
            scopes: vec!["organizations:read".into(), "projects:read".into()],
            allowed_project_refs: Some(vec!["ref_a".into()]),
            expires_at: Some("2099-01-01T00:00:00Z".into()),
        };
        let a = create_oauth(
            s,
            "supabase",
            "Compte Pro",
            &grant1,
            &Identity {
                external_id: "uid_1".into(),
                email: Some("pro@company.com".into()),
                display_name: Some("Alice".into()),
            },
            "oauth_profile",
        )
        .unwrap();
        assert_eq!(a.auth_kind, AuthKind::Oauth);
        assert!(a.has_refresh_token);
        assert_eq!(a.secret_last4.as_deref(), Some("1111"));
        assert_eq!(a.scopes, vec!["organizations:read", "projects:read"]);
        assert_eq!(a.allowed_project_refs, Some(vec!["ref_a".into()]));

        // Même identité OAuth → Conflict (évite les doublons).
        assert!(matches!(
            create_oauth(
                s,
                "supabase",
                "Doublon",
                &grant1,
                &Identity {
                    external_id: "uid_1".into(),
                    email: Some("pro@company.com".into()),
                    display_name: None,
                },
                "oauth_profile",
            ),
            Err(CoreError::Conflict(_))
        ));

        // Deuxième compte avec identité différente mais même e-mail → autorisé.
        let grant2 = OAuthGrant {
            access_token: SecretValue::new("sbp_oauth_acc_2222"),
            refresh_token: Some(SecretValue::new("sbp_oauth_ref_2222")),
            token_type: "Bearer".into(),
            scopes: vec!["organizations:read".into()],
            allowed_project_refs: None,
            expires_at: Some("2020-01-01T00:00:00Z".into()),
        };
        let b = create_oauth(
            s,
            "supabase",
            "Compte Perso",
            &grant2,
            &Identity {
                external_id: "uid_2".into(),
                email: Some("pro@company.com".into()),
                display_name: None,
            },
            "jwt_sub",
        )
        .unwrap();
        assert!(needs_refresh(b.expires_at.as_deref(), 300));
        assert!(!needs_refresh(a.expires_at.as_deref(), 300));

        // Rotation du refresh token sur A.
        let (rf_val, _) = oauth_refresh_material(s, &a.id).unwrap().unwrap();
        assert_eq!(rf_val.expose(), "sbp_oauth_ref_1111");
        let a_refreshed = apply_oauth_refresh(
            s,
            &a.id,
            &OAuthGrant {
                access_token: SecretValue::new("sbp_oauth_acc_3333"),
                refresh_token: Some(SecretValue::new("sbp_oauth_ref_3333")),
                token_type: "Bearer".into(),
                scopes: vec!["organizations:read".into(), "projects:read".into()],
                allowed_project_refs: Some(vec!["ref_a".into()]),
                expires_at: Some("2099-02-01T00:00:00Z".into()),
            },
        )
        .unwrap();
        assert_eq!(a_refreshed.secret_last4.as_deref(), Some("3333"));
        assert_eq!(token(s, &a.id).unwrap().expose(), "sbp_oauth_acc_3333");
        assert_eq!(
            oauth_refresh_material(s, &a.id)
                .unwrap()
                .unwrap()
                .0
                .expose(),
            "sbp_oauth_ref_3333"
        );

        // Protection contre connexions croisées lors d'un renouvellement OAuth.
        assert!(matches!(
            renew_oauth(
                s,
                &a.id,
                &grant2,
                &Identity {
                    external_id: "uid_999".into(),
                    email: None,
                    display_name: None,
                },
                "oauth_profile",
            ),
            Err(CoreError::Conflict(_))
        ));

        // Révocation sur B n'affecte pas A.
        mark_credential_revoked(s, &b.id, "invalid_grant").unwrap();
        assert_eq!(get(s, &b.id).unwrap().status, AccountStatus::Revoked);
        assert_eq!(get(s, &a.id).unwrap().status, AccountStatus::Active);

        // Déconnexion de A supprime tous ses secrets OAuth mais garde B.
        v.reauth(PASS, None).unwrap();
        let s = v.session().unwrap();
        assert_eq!(revocation_tokens(s, &a.id).unwrap().len(), 2);
        disconnect(s, &a.id).unwrap();
        assert!(revocation_tokens(s, &a.id).unwrap().is_empty());
        assert_eq!(list(s, Some("supabase")).unwrap().len(), 1);
    }
}
