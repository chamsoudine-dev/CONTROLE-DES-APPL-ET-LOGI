//! Flux OAuth 2.1 + PKCE officiel pour la Supabase Management API.
//!
//! Deux modes d'exécution uniformes :
//! - `Relay` : un relais stateless détient le `client_secret` hors du binaire distribué ;
//!   l'application conserve en mémoire le `code_verifier` (PKCE) et le `state` anti-CSRF.
//! - `DirectConfidential` : client confidentiel direct (BYO OAuth App / tests).
use crate::http::{validate_base_url, Auth, Body, HttpClient, Response};
use crate::supabase::MGMT_API;
use cc_core::accounts::{DiscoveredOrg, Identity, OAuthGrant};
use cc_core::crypto;
use cc_core::secrets::SecretValue;
use cc_core::{CoreError, Result};
use data_encoding::BASE64URL_NOPAD;
use reqwest::Method;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use url::Url;
use zeroize::Zeroizing;

pub const OAUTH_AUTHORIZE_URL: &str = "https://api.supabase.com/v1/oauth/authorize";
pub const OAUTH_TOKEN_PATH: &str = "/v1/oauth/token";
pub const OAUTH_REVOKE_PATH: &str = "/v1/oauth/revoke";

/// Backend utilisé pour l'échange de code, le rafraîchissement et la révocation OAuth.
#[derive(Clone)]
pub enum OAuthBackend {
    /// Relais stateless hébergeant uniquement `client_secret`.
    Relay {
        relay_url: String,
        client_id: String,
    },
    /// Client confidentiel direct (`Basic client_id:client_secret` vers `/v1/oauth/token`).
    DirectConfidential {
        client_id: String,
        client_secret: SecretValue,
        api_base: Option<String>,
    },
}

impl std::fmt::Debug for OAuthBackend {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Relay {
                relay_url,
                client_id,
            } => f
                .debug_struct("OAuthBackend::Relay")
                .field("relay_url", relay_url)
                .field("client_id", client_id)
                .finish(),
            Self::DirectConfidential {
                client_id,
                api_base,
                ..
            } => f
                .debug_struct("OAuthBackend::DirectConfidential")
                .field("client_id", client_id)
                .field("api_base", api_base)
                .finish_non_exhaustive(),
        }
    }
}

impl OAuthBackend {
    pub fn client_id(&self) -> &str {
        match self {
            Self::Relay { client_id, .. } | Self::DirectConfidential { client_id, .. } => client_id,
        }
    }

    fn validate(&self) -> Result<()> {
        if self.client_id().trim().is_empty() || self.client_id().len() > 256 {
            return Err(CoreError::Validation("client_id OAuth invalide".into()));
        }
        match self {
            Self::Relay { relay_url, .. } => {
                validate_base_url(relay_url)?;
            }
            Self::DirectConfidential {
                client_secret,
                api_base,
                ..
            } => {
                if client_secret.is_empty() {
                    return Err(CoreError::Validation("client_secret OAuth manquant".into()));
                }
                if let Some(b) = api_base {
                    validate_base_url(b)?;
                }
            }
        }
        Ok(())
    }
}

/// État éphémère PKCE + anti-CSRF généré côté cœur Rust (jamais persisté sur disque).
pub struct PkcePair {
    pub state: String,
    pub code_verifier: Zeroizing<String>,
    pub code_challenge: String,
}

/// Génère un état aléatoire 256 bits et une paire PKCE `S256` (RFC 7636).
pub fn generate_pkce() -> PkcePair {
    let state_bytes = crypto::random_bytes::<32>();
    let verifier_bytes = crypto::random_bytes::<48>();
    let state = BASE64URL_NOPAD.encode(&state_bytes);
    let code_verifier = Zeroizing::new(BASE64URL_NOPAD.encode(&verifier_bytes));
    let digest = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = BASE64URL_NOPAD.encode(&digest);
    PkcePair {
        state,
        code_verifier,
        code_challenge,
    }
}

/// Valide une `redirect_uri` OAuth : HTTPS obligatoire ou boucle locale (`127.0.0.1`/`localhost`).
pub fn validate_redirect_uri(raw: &str) -> Result<Url> {
    let u = validate_base_url(raw)?;
    if u.fragment().is_some() {
        return Err(CoreError::Validation(
            "fragment interdit dans redirect_uri".into(),
        ));
    }
    Ok(u)
}

/// Construit l'URL d'autorisation Supabase OAuth 2.1 + PKCE (`S256`).
pub fn build_authorize_url(
    authorize_base: Option<&str>,
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
    organization_slug: Option<&str>,
    project_ref: Option<&str>,
) -> Result<String> {
    if client_id.trim().is_empty() {
        return Err(CoreError::Validation("client_id OAuth requis".into()));
    }
    let base_raw = authorize_base.unwrap_or(OAUTH_AUTHORIZE_URL);
    let _ = validate_base_url(base_raw)?;
    let _ = validate_redirect_uri(redirect_uri)?;
    let mut params: Vec<(&str, &str)> = vec![
        ("response_type", "code"),
        ("client_id", client_id.trim()),
        ("redirect_uri", redirect_uri),
        ("state", state),
        ("code_challenge", code_challenge),
        ("code_challenge_method", "S256"),
    ];
    if let Some(org) = organization_slug.filter(|s| !s.trim().is_empty()) {
        params.push(("organization_slug", org.trim()));
    }
    if let Some(pref) = project_ref.filter(|s| !s.trim().is_empty()) {
        params.push(("project_ref", pref.trim()));
    }
    let url = Url::parse_with_params(base_raw, &params)
        .map_err(|_| CoreError::Validation("URL d'autorisation OAuth invalide".into()))?;
    Ok(url.into())
}

/// Valide la query de callback OAuth (anti-CSRF temps constant, gestion du refus utilisateur).
pub fn parse_callback_query(query: &str, expected_state: &str) -> Result<String> {
    let parsed: Vec<(String, String)> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    let param = |name: &str| {
        parsed
            .iter()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    };
    if let Some(err) = param("error") {
        let desc = param("error_description").unwrap_or_default();
        return Err(oauth_callback_error(err, desc));
    }
    let state = param("state")
        .ok_or_else(|| CoreError::Forbidden("paramètre state OAuth manquant".into()))?;
    if !crypto::ct_eq(state.as_bytes(), expected_state.as_bytes()) {
        return Err(CoreError::Forbidden(
            "paramètre state OAuth invalide (protection anti-CSRF)".into(),
        ));
    }
    let code = param("code")
        .map(str::trim)
        .filter(|c| !c.is_empty() && c.len() <= 2048)
        .ok_or_else(|| CoreError::Validation("code d'autorisation OAuth absent".into()))?;
    Ok(code.to_owned())
}

fn oauth_callback_error(err: &str, desc: &str) -> CoreError {
    if err == "access_denied" {
        return CoreError::Forbidden("autorisation refusée par l'utilisateur".into());
    }
    if desc.is_empty() {
        CoreError::External(format!("erreur OAuth ({err})"))
    } else {
        let clean: String = desc.chars().filter(|c| !c.is_control()).take(200).collect();
        CoreError::External(format!("erreur OAuth ({err}) : {clean}"))
    }
}

#[derive(Deserialize)]
struct OAuthTokenPayload {
    access_token: Option<String>,
    refresh_token: Option<String>,
    token_type: Option<String>,
    expires_in: Option<i64>,
    scope: Option<String>,
    project_refs: Option<Vec<String>>,
    error: Option<String>,
    error_description: Option<String>,
}

fn parse_token_response(resp: Response) -> Result<OAuthGrant> {
    let status = resp.status;
    let payload: OAuthTokenPayload = resp.json().map_err(|_| {
        if status.as_u16() == 401 {
            CoreError::Forbidden("authentification OAuth refusée".into())
        } else {
            CoreError::External(format!("réponse OAuth invalide (HTTP {})", status.as_u16()))
        }
    })?;
    if let Some(err) = payload.error.as_deref() {
        let desc = payload.error_description.as_deref().unwrap_or_default();
        if err == "invalid_grant" || status.as_u16() == 401 {
            return Err(CoreError::Forbidden(
                "code ou jeton OAuth expiré ou révoqué".into(),
            ));
        }
        return Err(oauth_callback_error(err, desc));
    }
    if !status.is_success() {
        if status.as_u16() == 401 {
            return Err(CoreError::Forbidden("jeton OAuth expiré ou révoqué".into()));
        }
        return Err(CoreError::External(format!(
            "échec échange OAuth (HTTP {})",
            status.as_u16()
        )));
    }
    let access_raw = payload
        .access_token
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| CoreError::External("access_token absent de la réponse OAuth".into()))?;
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
        allowed_project_refs: payload.project_refs,
        expires_at,
    })
}

async fn post_token_request(backend: &OAuthBackend, params: &[(&str, &str)]) -> Result<OAuthGrant> {
    backend.validate()?;
    let resp = match backend {
        OAuthBackend::Relay {
            relay_url,
            client_id,
        } => {
            let http = HttpClient::new(relay_url, Auth::None)?;
            let mut map = serde_json::Map::new();
            map.insert(
                "client_id".into(),
                serde_json::Value::String(client_id.clone()),
            );
            for (k, v) in params {
                map.insert((*k).into(), serde_json::Value::String((*v).into()));
            }
            let url = http.url("/token")?;
            http.send_url(
                Method::POST,
                url,
                Some(Body::Json(serde_json::Value::Object(map))),
                &[],
            )
            .await?
        }
        OAuthBackend::DirectConfidential {
            client_id,
            client_secret,
            api_base,
        } => {
            let base = api_base.as_deref().unwrap_or(MGMT_API);
            let http = HttpClient::new(
                base,
                Auth::Basic {
                    user: client_id.clone(),
                    pass: client_secret.clone(),
                },
            )?;
            let url = http.url(OAUTH_TOKEN_PATH)?;
            let form: Vec<(String, String)> = params
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
                .collect();
            http.send_url(Method::POST, url, Some(Body::Form(form)), &[])
                .await?
        }
    };
    parse_token_response(resp)
}

/// Échange un code d'autorisation OAuth + `code_verifier` PKCE contre un `OAuthGrant`.
pub async fn exchange_code(
    backend: &OAuthBackend,
    code: &str,
    redirect_uri: &str,
    code_verifier: &str,
) -> Result<OAuthGrant> {
    if code.trim().is_empty() || code_verifier.trim().is_empty() {
        return Err(CoreError::Validation(
            "code ou code_verifier OAuth manquant".into(),
        ));
    }
    let _ = validate_redirect_uri(redirect_uri)?;
    post_token_request(
        backend,
        &[
            ("grant_type", "authorization_code"),
            ("code", code.trim()),
            ("redirect_uri", redirect_uri),
            ("code_verifier", code_verifier.trim()),
        ],
    )
    .await
}

/// Renouvelle un `access_token` expiré à l'aide du `refresh_token`.
pub async fn refresh_access_token(
    backend: &OAuthBackend,
    refresh_token: &SecretValue,
) -> Result<OAuthGrant> {
    if refresh_token.is_empty() {
        return Err(CoreError::Validation("refresh_token manquant".into()));
    }
    post_token_request(
        backend,
        &[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token.expose()),
        ],
    )
    .await
}

/// Révocation distante (meilleur effort) d'un jeton OAuth auprès de Supabase.
pub async fn revoke_token(backend: &OAuthBackend, token: &SecretValue) -> Result<()> {
    if token.is_empty() {
        return Ok(());
    }
    backend.validate()?;
    let resp = match backend {
        OAuthBackend::Relay {
            relay_url,
            client_id,
        } => {
            let http = HttpClient::new(relay_url, Auth::None)?;
            let url = http.url("/revoke")?;
            http.send_url(
                Method::POST,
                url,
                Some(Body::Json(serde_json::json!({
                    "client_id": client_id,
                    "token": token.expose()
                }))),
                &[],
            )
            .await?
        }
        OAuthBackend::DirectConfidential {
            client_id,
            client_secret,
            api_base,
        } => {
            let base = api_base.as_deref().unwrap_or(MGMT_API);
            let http = HttpClient::new(
                base,
                Auth::Basic {
                    user: client_id.clone(),
                    pass: client_secret.clone(),
                },
            )?;
            let url = http.url(OAUTH_REVOKE_PATH)?;
            http.send_url(
                Method::POST,
                url,
                Some(Body::Form(vec![(
                    "token".into(),
                    token.expose().to_owned(),
                )])),
                &[],
            )
            .await?
        }
    };
    if resp.status.is_success() || resp.status.as_u16() == 400 || resp.status.as_u16() == 404 {
        Ok(())
    } else {
        Err(CoreError::External(format!(
            "révocation OAuth refusée (HTTP {})",
            resp.status.as_u16()
        )))
    }
}

/// Identité de repli stable pour un jeton OAuth très restreint lorsque `/v1/profile`
/// et les claims JWT `sub` sont indisponibles : hachage trié des organisations autorisées.
pub fn fallback_org_identity(orgs: &[DiscoveredOrg]) -> Option<(Identity, &'static str)> {
    if orgs.is_empty() {
        return None;
    }
    let mut ids: Vec<&str> = orgs.iter().map(|o| o.external_id.as_str()).collect();
    ids.sort_unstable();
    ids.dedup();
    let joined = ids.join("|");
    let digest = crypto::sha256_hex(joined.as_bytes());
    Some((
        Identity {
            external_id: format!("orgs:{}", &digest[..24]),
            email: None,
            display_name: Some(orgs[0].name.clone()).filter(|n| !n.trim().is_empty()),
        },
        "org_set",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{basic_auth, body_string_contains, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[test]
    fn pkce_and_authorize_url() {
        let p = generate_pkce();
        assert!(p.code_verifier.len() >= 43 && p.code_verifier.len() <= 128);
        assert!(!p.code_challenge.is_empty());
        assert_ne!(p.code_verifier.as_str(), p.code_challenge);
        let url = build_authorize_url(
            None,
            "cid_123",
            "http://127.0.0.1:49152/callback",
            &p.state,
            &p.code_challenge,
            Some("my-org"),
            None,
        )
        .unwrap();
        assert!(url.starts_with("https://api.supabase.com/v1/oauth/authorize?"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("organization_slug=my-org"));
        assert!(build_authorize_url(
            Some("http://evil.example.com/auth"),
            "cid",
            "http://127.0.0.1:49152/callback",
            &p.state,
            &p.code_challenge,
            None,
            None,
        )
        .is_err());
    }

    #[test]
    fn callback_query_validates_state_and_errors() {
        assert_eq!(
            parse_callback_query("code=abc123&state=s1", "s1").unwrap(),
            "abc123"
        );
        assert!(matches!(
            parse_callback_query("code=abc123&state=wrong", "s1"),
            Err(CoreError::Forbidden(_))
        ));
        assert!(matches!(
            parse_callback_query("error=access_denied&state=s1", "s1"),
            Err(CoreError::Forbidden(_))
        ));
        assert!(parse_callback_query("state=s1", "s1").is_err());
    }

    #[tokio::test]
    async fn direct_confidential_exchange_refresh_and_revoke() {
        let s = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/v1/oauth/token"))
            .and(basic_auth("cid", "csec"))
            .and(body_string_contains("grant_type=authorization_code"))
            .and(body_string_contains("code_verifier=verif"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "access_token": "acc_1",
                "refresh_token": "ref_1",
                "token_type": "Bearer",
                "expires_in": 3600,
                "scope": "organizations:read projects:read",
                "project_refs": ["proj_1"]
            })))
            .mount(&s)
            .await;

        let backend = OAuthBackend::DirectConfidential {
            client_id: "cid".into(),
            client_secret: SecretValue::new("csec"),
            api_base: Some(s.uri()),
        };
        let grant = exchange_code(
            &backend,
            "auth_code_1",
            "http://127.0.0.1:49152/callback",
            "verif",
        )
        .await
        .unwrap();
        assert_eq!(grant.access_token.expose(), "acc_1");
        assert_eq!(grant.refresh_token.as_ref().unwrap().expose(), "ref_1");
        assert_eq!(grant.scopes, vec!["organizations:read", "projects:read"]);
        assert_eq!(grant.allowed_project_refs, Some(vec!["proj_1".into()]));
        assert!(grant.expires_at.is_some());

        // Refresh avec invalid_grant → Forbidden.
        let s2 = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/v1/oauth/token"))
            .respond_with(ResponseTemplate::new(400).set_body_json(serde_json::json!({
                "error": "invalid_grant",
                "error_description": "Token has been revoked"
            })))
            .mount(&s2)
            .await;
        let b2 = OAuthBackend::DirectConfidential {
            client_id: "cid".into(),
            client_secret: SecretValue::new("csec"),
            api_base: Some(s2.uri()),
        };
        assert!(matches!(
            refresh_access_token(&b2, &SecretValue::new("ref_1")).await,
            Err(CoreError::Forbidden(_))
        ));
    }

    #[tokio::test]
    async fn relay_exchange_and_refresh() {
        let s = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/token"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "access_token": "acc_relay",
                "refresh_token": "ref_relay",
                "expires_in": 1800,
                "scope": "projects:read"
            })))
            .mount(&s)
            .await;
        Mock::given(method("POST"))
            .and(path("/revoke"))
            .respond_with(ResponseTemplate::new(200))
            .mount(&s)
            .await;

        let backend = OAuthBackend::Relay {
            relay_url: s.uri(),
            client_id: "cid_pub".into(),
        };
        let grant = exchange_code(&backend, "c1", "http://127.0.0.1:49152/callback", "verif_1")
            .await
            .unwrap();
        assert_eq!(grant.access_token.expose(), "acc_relay");
        revoke_token(&backend, &grant.access_token).await.unwrap();
    }
}
