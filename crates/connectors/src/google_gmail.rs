//! Intégration Google OAuth 2.0 (client natif PKCE) & assistant de découverte Gmail (facultatif).
//!
//! Principes stricts :
//! - Lecture seule en mémoire volatile uniquement : aucun corps d'e-mail n'est persisté en base.
//! - Aucune extraction de mots de passe, jetons, liens magiques ou secrets.
//! - Aucune connexion automatique à Supabase : ne propose que des suggestions à valider.
use crate::http::{validate_base_url, Auth, Body, HttpClient, Response};
use crate::supabase_oauth::validate_redirect_uri;
use cc_core::accounts::{Identity, OAuthGrant};
use cc_core::secrets::SecretValue;
use cc_core::{CoreError, Result};
use data_encoding::BASE64URL_NOPAD;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use url::Url;

pub const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const GOOGLE_TOKEN_BASE: &str = "https://oauth2.googleapis.com";
pub const GOOGLE_USERINFO_BASE: &str = "https://openidconnect.googleapis.com";
pub const GMAIL_API_BASE: &str = "https://gmail.googleapis.com";

pub const SCOPE_OIDC: &str = "openid email profile";
pub const SCOPE_GMAIL_READONLY: &str = "https://www.googleapis.com/auth/gmail.readonly";
pub const SCOPE_GMAIL_METADATA: &str = "https://www.googleapis.com/auth/gmail.metadata";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GmailScopeMode {
    #[default]
    Readonly,
    Metadata,
}

impl GmailScopeMode {
    pub fn parse(s: &str) -> Self {
        if s == "metadata" {
            Self::Metadata
        } else {
            Self::Readonly
        }
    }

    pub fn scope_str(self) -> &'static str {
        match self {
            Self::Readonly => SCOPE_GMAIL_READONLY,
            Self::Metadata => SCOPE_GMAIL_METADATA,
        }
    }
}

#[derive(Clone)]
pub struct GoogleOAuthConfig {
    pub client_id: String,
    pub client_secret: Option<SecretValue>,
    pub scope_mode: GmailScopeMode,
    pub auth_base: Option<String>,
    pub token_base: Option<String>,
}

impl std::fmt::Debug for GoogleOAuthConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GoogleOAuthConfig")
            .field("client_id", &self.client_id)
            .field("scope_mode", &self.scope_mode)
            .finish_non_exhaustive()
    }
}

impl GoogleOAuthConfig {
    fn validate(&self) -> Result<()> {
        if self.client_id.trim().is_empty() || self.client_id.len() > 256 {
            return Err(CoreError::Validation("Client ID Google invalide".into()));
        }
        if let Some(b) = &self.auth_base {
            validate_base_url(b)?;
        }
        if let Some(b) = &self.token_base {
            validate_base_url(b)?;
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct DetectedDashboardRef {
    pub project_ref: String,
    pub email_hint: Option<String>,
    pub category: String,
    pub date: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct GmailDiscoveryReport {
    pub scope_mode: GmailScopeMode,
    pub messages_scanned: usize,
    pub supabase_messages_found: usize,
    pub detected_emails: Vec<String>,
    pub detected_projects: Vec<DetectedDashboardRef>,
}

/// Construit l'URL d'autorisation Google OAuth 2.0 native avec PKCE `S256`.
pub fn build_google_authorize_url(
    cfg: &GoogleOAuthConfig,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> Result<String> {
    cfg.validate()?;
    let _ = validate_redirect_uri(redirect_uri)?;
    let base = cfg.auth_base.as_deref().unwrap_or(GOOGLE_AUTH_URL);
    let scopes = format!("{SCOPE_OIDC} {}", cfg.scope_mode.scope_str());
    let params = [
        ("response_type", "code"),
        ("client_id", cfg.client_id.trim()),
        ("redirect_uri", redirect_uri),
        ("scope", scopes.as_str()),
        ("state", state),
        ("code_challenge", code_challenge),
        ("code_challenge_method", "S256"),
        ("access_type", "offline"),
        ("prompt", "consent select_account"),
    ];
    let url = Url::parse_with_params(base, &params)
        .map_err(|_| CoreError::Validation("URL d'autorisation Google invalide".into()))?;
    Ok(url.into())
}

#[derive(Deserialize)]
struct GoogleTokenPayload {
    access_token: Option<String>,
    refresh_token: Option<String>,
    token_type: Option<String>,
    expires_in: Option<i64>,
    scope: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

fn parse_google_token_response(resp: Response) -> Result<OAuthGrant> {
    let status = resp.status;
    let payload: GoogleTokenPayload = resp.json().map_err(|_| {
        if status.as_u16() == 401 {
            CoreError::Forbidden("authentification Google refusée".into())
        } else {
            CoreError::External(format!(
                "réponse Google OAuth invalide (HTTP {})",
                status.as_u16()
            ))
        }
    })?;
    if let Some(err) = payload.error.as_deref() {
        if err == "invalid_grant" || status.as_u16() == 401 {
            return Err(CoreError::Forbidden(
                "jeton ou code Google OAuth expiré ou révoqué".into(),
            ));
        }
        let desc = payload.error_description.as_deref().unwrap_or_default();
        return Err(CoreError::External(if desc.is_empty() {
            format!("erreur Google OAuth ({err})")
        } else {
            format!("erreur Google OAuth ({err}) : {desc}")
        }));
    }
    if !status.is_success() {
        return Err(CoreError::External(format!(
            "échec Google OAuth (HTTP {})",
            status.as_u16()
        )));
    }
    let access_raw = payload
        .access_token
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| CoreError::External("access_token absent de la réponse Google".into()))?;
    let refresh_token = payload
        .refresh_token
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .map(SecretValue::new);
    let expires_at = payload.expires_in.and_then(|secs| {
        let clamped = secs.clamp(1, 365 * 24 * 3600);
        let exp = time::OffsetDateTime::now_utc() + time::Duration::seconds(clamped);
        exp.format(&time::format_description::well_known::Rfc3339)
            .ok()
    });
    let scopes = payload
        .scope
        .as_deref()
        .map(|s| {
            s.split_whitespace()
                .filter(|x| !x.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    Ok(OAuthGrant {
        access_token: SecretValue::new(access_raw),
        refresh_token,
        token_type: payload.token_type.unwrap_or_else(|| "Bearer".into()),
        scopes,
        allowed_project_refs: None,
        expires_at,
    })
}

async fn post_google_token(
    cfg: &GoogleOAuthConfig,
    mut form: Vec<(String, String)>,
) -> Result<OAuthGrant> {
    cfg.validate()?;
    form.push(("client_id".into(), cfg.client_id.trim().to_owned()));
    if let Some(sec) = &cfg.client_secret {
        if !sec.is_empty() {
            form.push(("client_secret".into(), sec.expose().to_owned()));
        }
    }
    let base = cfg.token_base.as_deref().unwrap_or(GOOGLE_TOKEN_BASE);
    let http = HttpClient::new(base, Auth::None)?;
    let url = http.url("/token")?;
    let resp = http
        .send_url(Method::POST, url, Some(Body::Form(form)), &[])
        .await?;
    parse_google_token_response(resp)
}

/// Échange le code d'autorisation Google + PKCE contre un `OAuthGrant`.
pub async fn exchange_google_code(
    cfg: &GoogleOAuthConfig,
    code: &str,
    redirect_uri: &str,
    code_verifier: &str,
) -> Result<OAuthGrant> {
    if code.trim().is_empty() || code_verifier.trim().is_empty() {
        return Err(CoreError::Validation(
            "code ou code_verifier Google manquant".into(),
        ));
    }
    let _ = validate_redirect_uri(redirect_uri)?;
    post_google_token(
        cfg,
        vec![
            ("grant_type".into(), "authorization_code".into()),
            ("code".into(), code.trim().to_owned()),
            ("redirect_uri".into(), redirect_uri.to_owned()),
            ("code_verifier".into(), code_verifier.trim().to_owned()),
        ],
    )
    .await
}

/// Rafraîchit un `access_token` Google via son `refresh_token`.
pub async fn refresh_google_token(
    cfg: &GoogleOAuthConfig,
    refresh_token: &SecretValue,
) -> Result<OAuthGrant> {
    if refresh_token.is_empty() {
        return Err(CoreError::Validation(
            "refresh_token Google manquant".into(),
        ));
    }
    post_google_token(
        cfg,
        vec![
            ("grant_type".into(), "refresh_token".into()),
            ("refresh_token".into(), refresh_token.expose().to_owned()),
        ],
    )
    .await
}

/// Révoque un jeton Google (meilleur effort).
pub async fn revoke_google_token(token_base: Option<&str>, token: &SecretValue) -> Result<()> {
    if token.is_empty() {
        return Ok(());
    }
    let base = token_base.unwrap_or(GOOGLE_TOKEN_BASE);
    let http = HttpClient::new(base, Auth::None)?;
    let url = http.url("/revoke")?;
    let resp = http
        .send_url(
            Method::POST,
            url,
            Some(Body::Form(vec![(
                "token".into(),
                token.expose().to_owned(),
            )])),
            &[],
        )
        .await?;
    if resp.status.is_success() || resp.status.as_u16() == 400 {
        Ok(())
    } else {
        Err(CoreError::External(format!(
            "révocation Google refusée (HTTP {})",
            resp.status.as_u16()
        )))
    }
}

/// Récupère l'identité Google stable (`sub`) et l'e-mail vérifié via OpenID UserInfo.
pub async fn fetch_google_identity(
    userinfo_base: Option<&str>,
    access_token: SecretValue,
) -> Result<Identity> {
    let base = userinfo_base.unwrap_or(GOOGLE_USERINFO_BASE);
    let http = HttpClient::new(base, Auth::Bearer(access_token))?;
    let r = http.get("/v1/userinfo").await?;
    if r.status.as_u16() == 401 {
        return Err(CoreError::Forbidden("jeton Google refusé ou expiré".into()));
    }
    let v: serde_json::Value = r.ok()?.json()?;
    let sub = v["sub"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| CoreError::External("identifiant Google (sub) absent".into()))?;
    Ok(Identity {
        external_id: sub.to_owned(),
        email: v["email"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
        display_name: v["name"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
    })
}

fn is_supabase_sender(from: &str) -> bool {
    let low = from.to_ascii_lowercase();
    low.contains("supabase.com") || low.contains("supabase.io")
}

fn extract_email_addr(header: &str) -> Option<String> {
    let candidate = if let Some((_, rest)) = header.rsplit_once('<') {
        rest.split('>').next().unwrap_or(header)
    } else {
        header
    };
    let clean = candidate.trim().trim_matches('"').to_ascii_lowercase();
    if clean.contains('@') && clean.contains('.') && clean.len() <= 254 && !clean.contains(' ') {
        Some(clean)
    } else {
        None
    }
}

fn classify_subject(subject: &str) -> &'static str {
    let low = subject.to_ascii_lowercase();
    if low.contains("invite") || low.contains("invitation") || low.contains("organization") {
        "Invitation / Organisation"
    } else if low.contains("welcome") || low.contains("bienvenue") || low.contains("confirm") {
        "Création / Bienvenue"
    } else {
        "Notification projet"
    }
}

/// Extrait uniquement des références `project_ref` sûres depuis les liens du Dashboard Supabase.
/// N'extrait jamais de paramètres query/fragment ni de liens d'authentification.
fn extract_dashboard_project_refs(text: &str) -> Vec<String> {
    const PREFIX: &str = "supabase.com/dashboard/project/";
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(idx) = rest.find(PREFIX) {
        let after = &rest[idx + PREFIX.len()..];
        let seg: String = after
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .take(36)
            .collect();
        if (8..=36).contains(&seg.len())
            && !matches!(seg.as_str(), "new" | "settings" | "account")
            && !out.contains(&seg)
        {
            out.push(seg);
        }
        rest = after;
    }
    out
}

fn collect_body_text(part: &serde_json::Value, out: &mut String) {
    if out.len() >= 128 * 1024 {
        return;
    }
    if let Some(data) = part["body"]["data"].as_str() {
        if let Ok(bytes) = BASE64URL_NOPAD.decode(data.as_bytes()) {
            let s = String::from_utf8_lossy(&bytes);
            out.push_str(&s);
            out.push('\n');
        }
    }
    if let Some(parts) = part["parts"].as_array() {
        for p in parts {
            collect_body_text(p, out);
        }
    }
}

fn header_value<'a>(msg: &'a serde_json::Value, name: &str) -> Option<&'a str> {
    msg["payload"]["headers"]
        .as_array()?
        .iter()
        .find(|h| {
            h["name"]
                .as_str()
                .is_some_and(|n| n.eq_ignore_ascii_case(name))
        })
        .and_then(|h| h["value"].as_str())
}

/// Recherche en mémoire volatile uniquement les indices de comptes/projets Supabase dans Gmail.
/// Aucun contenu d'e-mail n'est écrit sur disque ni renvoyé en clair.
pub async fn discover_supabase_hints(
    access_token: SecretValue,
    scope_mode: GmailScopeMode,
    account_email: Option<&str>,
    gmail_base: Option<&str>,
) -> Result<GmailDiscoveryReport> {
    let base = gmail_base.unwrap_or(GMAIL_API_BASE);
    let http = HttpClient::new(base, Auth::Bearer(access_token))?;

    let base_list_path = match scope_mode {
        GmailScopeMode::Readonly => {
            "/gmail/v1/users/me/messages?maxResults=25&q=from%3Asupabase.com%20OR%20from%3Asupabase.io"
        }
        // Le scope gmail.metadata interdit le paramètre `q` (HTTP 403) : on liste sans `q` et filtre localement.
        GmailScopeMode::Metadata => "/gmail/v1/users/me/messages?maxResults=35",
    };

    let mut ids: Vec<String> = Vec::new();
    let mut page_token: Option<String> = None;
    for _page in 0..4 {
        let list_path = match &page_token {
            Some(tok) => {
                let enc: String = url::form_urlencoded::byte_serialize(tok.as_bytes()).collect();
                format!("{base_list_path}&pageToken={enc}")
            }
            None => base_list_path.to_owned(),
        };
        let list_resp = http.get(&list_path).await?;
        if list_resp.status.as_u16() == 401 {
            return Err(CoreError::Forbidden("jeton Gmail expiré ou révoqué".into()));
        }
        if list_resp.status.as_u16() == 403 {
            return Err(CoreError::Forbidden(
                "permission Gmail insuffisante : vérifiez le scope accordé".into(),
            ));
        }
        let list_json: serde_json::Value = list_resp.ok()?.json()?;
        if let Some(arr) = list_json["messages"].as_array() {
            for m in arr {
                if let Some(id) = m["id"].as_str() {
                    if !ids.iter().any(|x| x == id) {
                        ids.push(id.to_owned());
                    }
                    if ids.len() >= 100 {
                        break;
                    }
                }
            }
        }
        page_token = list_json["nextPageToken"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        if page_token.is_none() || ids.len() >= 100 {
            break;
        }
    }

    let mut emails = BTreeSet::new();
    let mut seen_refs = BTreeSet::new();
    let mut detected_projects = Vec::new();
    let mut supabase_messages_found = 0usize;

    for id in &ids {
        let fmt = match scope_mode {
            GmailScopeMode::Readonly => "full",
            GmailScopeMode::Metadata => {
                "metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Delivered-To&metadataHeaders=Subject&metadataHeaders=Date"
            }
        };
        let path = format!("/gmail/v1/users/me/messages/{id}?format={fmt}");
        let r = http.get(&path).await?;
        if !r.status.is_success() {
            continue;
        }
        let msg: serde_json::Value = match r.json() {
            Ok(v) => v,
            Err(_) => continue,
        };
        let from = header_value(&msg, "From").unwrap_or_default();
        if !is_supabase_sender(from) {
            continue;
        }
        supabase_messages_found += 1;
        let to_addr = header_value(&msg, "Delivered-To")
            .or_else(|| header_value(&msg, "To"))
            .and_then(extract_email_addr)
            .or_else(|| account_email.map(str::to_ascii_lowercase));
        if let Some(ref e) = to_addr {
            emails.insert(e.clone());
        }
        if scope_mode == GmailScopeMode::Readonly {
            let mut body_text = String::new();
            collect_body_text(&msg["payload"], &mut body_text);
            let subject = header_value(&msg, "Subject").unwrap_or_default();
            let date = header_value(&msg, "Date").map(|d| d.chars().take(32).collect());
            let category = classify_subject(subject).to_owned();
            for pref in extract_dashboard_project_refs(&body_text) {
                if seen_refs.insert(pref.clone()) {
                    detected_projects.push(DetectedDashboardRef {
                        project_ref: pref,
                        email_hint: to_addr.clone(),
                        category: category.clone(),
                        date: date.clone(),
                    });
                }
            }
        }
    }

    if supabase_messages_found > 0 {
        if let Some(e) = account_email {
            emails.insert(e.to_ascii_lowercase());
        }
    }

    Ok(GmailDiscoveryReport {
        scope_mode,
        messages_scanned: ids.len(),
        supabase_messages_found,
        detected_emails: emails.into_iter().collect(),
        detected_projects,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[test]
    fn authorize_url_and_ref_extraction_safety() {
        let cfg = GoogleOAuthConfig {
            client_id: "g_cid.apps.googleusercontent.com".into(),
            client_secret: None,
            scope_mode: GmailScopeMode::Readonly,
            auth_base: None,
            token_base: None,
        };
        let url =
            build_google_authorize_url(&cfg, "http://127.0.0.1:49152/callback", "st_1", "ch_1")
                .unwrap();
        assert!(url.starts_with(GOOGLE_AUTH_URL));
        assert!(url.contains("gmail.readonly"));
        assert!(url.contains("code_challenge_method=S256"));

        let body = "Bienvenue ! Ouvrez https://supabase.com/dashboard/project/abcdefghijklmnop/settings et ignorez https://supabase.com/dashboard/project/new ou ?token=SECRET_DO_NOT_EXTRACT";
        assert_eq!(
            extract_dashboard_project_refs(body),
            vec!["abcdefghijklmnop"]
        );
    }

    #[tokio::test]
    async fn google_exchange_userinfo_and_gmail_discovery_readonly() {
        let s = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/token"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "access_token": "ya29_acc",
                "refresh_token": "1//ref",
                "expires_in": 3600,
                "scope": "openid email https://www.googleapis.com/auth/gmail.readonly"
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/v1/userinfo"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "sub": "google-sub-123",
                "email": "user@gmail.com",
                "name": "Alice"
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages"))
            .and(query_param("q", "from:supabase.com OR from:supabase.io"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "messages": [{"id": "m1"}]
            })))
            .mount(&s)
            .await;

        let html_b64 = BASE64URL_NOPAD.encode(
            b"Projet pret: https://supabase.com/dashboard/project/xyz123456789?token=ignored",
        );
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages/m1"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "m1",
                "payload": {
                    "headers": [
                        {"name": "From", "value": "Supabase <noreply@supabase.com>"},
                        {"name": "Delivered-To", "value": "work+supa@gmail.com"},
                        {"name": "Subject", "value": "Welcome to Supabase"},
                        {"name": "Date", "value": "Thu, 03 Dec 2026 10:00:00 +0000"}
                    ],
                    "body": {"data": html_b64}
                }
            })))
            .mount(&s)
            .await;

        let cfg = GoogleOAuthConfig {
            client_id: "g_cid".into(),
            client_secret: None,
            scope_mode: GmailScopeMode::Readonly,
            auth_base: None,
            token_base: Some(s.uri()),
        };
        let grant = exchange_google_code(&cfg, "gcode", "http://127.0.0.1:49152/callback", "v1")
            .await
            .unwrap();
        assert_eq!(grant.access_token.expose(), "ya29_acc");

        let ident = fetch_google_identity(Some(&s.uri()), grant.access_token.clone())
            .await
            .unwrap();
        assert_eq!(ident.external_id, "google-sub-123");
        assert_eq!(ident.email.as_deref(), Some("user@gmail.com"));

        let report = discover_supabase_hints(
            grant.access_token,
            GmailScopeMode::Readonly,
            ident.email.as_deref(),
            Some(&s.uri()),
        )
        .await
        .unwrap();
        assert_eq!(report.supabase_messages_found, 1);
        assert!(report
            .detected_emails
            .contains(&"work+supa@gmail.com".to_string()));
        assert_eq!(report.detected_projects[0].project_ref, "xyz123456789");
    }

    #[tokio::test]
    async fn gmail_metadata_mode_filters_without_q_param() {
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "messages": [{"id": "m1"}, {"id": "m2"}]
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages/m1"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "m1",
                "payload": {
                    "headers": [
                        {"name": "From", "value": "newsletter@other.com"},
                        {"name": "To", "value": "user@gmail.com"}
                    ]
                }
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages/m2"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "m2",
                "payload": {
                    "headers": [
                        {"name": "From", "value": "Supabase <team@supabase.io>"},
                        {"name": "To", "value": "alice@gmail.com"}
                    ]
                }
            })))
            .mount(&s)
            .await;

        let report = discover_supabase_hints(
            SecretValue::new("tok"),
            GmailScopeMode::Metadata,
            Some("alice@gmail.com"),
            Some(&s.uri()),
        )
        .await
        .unwrap();
        assert_eq!(report.messages_scanned, 2);
        assert_eq!(report.supabase_messages_found, 1);
        assert_eq!(report.detected_emails, vec!["alice@gmail.com"]);
        assert!(report.detected_projects.is_empty());
    }

    #[tokio::test]
    async fn gmail_discovery_paginates_next_page_token() {
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages"))
            .and(query_param("pageToken", "pg2"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "messages": [{"id": "m2"}]
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "messages": [{"id": "m1"}],
                "nextPageToken": "pg2"
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages/m1"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "m1",
                "payload": {"headers": [
                    {"name": "From", "value": "noreply@supabase.com"},
                    {"name": "To", "value": "first@gmail.com"}
                ]}
            })))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/gmail/v1/users/me/messages/m2"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "m2",
                "payload": {"headers": [
                    {"name": "From", "value": "noreply@supabase.com"},
                    {"name": "To", "value": "second@gmail.com"}
                ]}
            })))
            .mount(&s)
            .await;

        let report = discover_supabase_hints(
            SecretValue::new("tok"),
            GmailScopeMode::Readonly,
            None,
            Some(&s.uri()),
        )
        .await
        .unwrap();
        assert_eq!(report.messages_scanned, 2);
        assert_eq!(report.supabase_messages_found, 2);
        assert_eq!(
            report.detected_emails,
            vec!["first@gmail.com", "second@gmail.com"]
        );
    }
}
