//! Commandes : comptes externes multiples (Supabase & Google Gmail optionnel),
//! OAuth 2.1 PKCE et rattachement aux applications.
//! Le verrou du coffre est relâché avant tout appel réseau ; aucun jeton ne repart vers l'interface.
use crate::state::{AppState, CmdResult};
use cc_connectors::google_gmail::{self, DetectedDashboardRef, GmailScopeMode, GoogleOAuthConfig};
use cc_connectors::supabase_oauth::{self, OAuthBackend};
use cc_core::accounts::{
    self, Account, AccountStatus, AppConnection, AuthKind, Discovery, Identity, ProjectView,
};
use cc_core::policy::{Action, Role};
use cc_core::secrets::SecretValue;
use cc_core::{apps, new_id, profile, CoreError};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const OAUTH_FLOW_TIMEOUT: Duration = Duration::from_secs(300);

fn check_len(s: &str, max: usize) -> CmdResult<()> {
    if s.len() > max {
        Err(CoreError::Validation("valeur trop longue".into()))
    } else {
        Ok(())
    }
}

fn check_provider(p: &str) -> CmdResult<()> {
    if matches!(p, "supabase" | "google") {
        Ok(())
    } else {
        Err(CoreError::Validation(format!(
            "fournisseur non pris en charge : {p}"
        )))
    }
}

fn oauth_setting_key(provider: &str) -> String {
    format!("oauth.{provider}.config")
}

fn oauth_secret_id(provider: &str) -> String {
    format!("oauth-client-secret:{provider}")
}

// ---------------------------------------------------------------------------- Configuration OAuth

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct StoredOAuthConfig {
    #[serde(default)]
    mode: String,
    #[serde(default)]
    client_id: String,
    #[serde(default)]
    relay_url: String,
    #[serde(default)]
    redirect_uri: String,
    #[serde(default)]
    loopback_port: Option<u16>,
    #[serde(default)]
    scope_mode: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct OAuthConfigView {
    pub configured: bool,
    pub mode: String,
    pub client_id: String,
    pub relay_url: String,
    pub redirect_uri: String,
    pub loopback_port: Option<u16>,
    pub scope_mode: String,
    pub has_client_secret: bool,
}

#[derive(Clone, Debug, Deserialize)]
pub struct OAuthConfigInput {
    pub mode: String,
    pub client_id: String,
    pub relay_url: String,
    pub redirect_uri: String,
    pub loopback_port: Option<u16>,
    #[serde(default)]
    pub scope_mode: Option<String>,
    pub client_secret: Option<String>,
}

fn load_stored_oauth_config(s: &cc_core::vault::Session, provider: &str) -> StoredOAuthConfig {
    let raw = profile::get_setting(&s.conn.lock(), &oauth_setting_key(provider))
        .ok()
        .flatten();
    let mut cfg: StoredOAuthConfig = raw
        .as_deref()
        .and_then(|j| serde_json::from_str(j).ok())
        .unwrap_or_default();
    if provider == "supabase" {
        if cfg.client_id.is_empty() {
            if let Some(cid) = option_env!("CC_SUPABASE_OAUTH_CLIENT_ID") {
                cid.clone_into(&mut cfg.client_id);
            }
        }
        if cfg.relay_url.is_empty() {
            if let Some(rel) = option_env!("CC_SUPABASE_OAUTH_RELAY_URL") {
                rel.clone_into(&mut cfg.relay_url);
            }
        }
        if cfg.mode.is_empty() {
            cfg.mode = "relay".into();
        }
    } else if provider == "google" {
        if cfg.client_id.is_empty() {
            if let Some(cid) = option_env!("CC_GOOGLE_OAUTH_CLIENT_ID") {
                cid.clone_into(&mut cfg.client_id);
            }
        }
        if cfg.mode.is_empty() {
            cfg.mode = "native".into();
        }
        if cfg.scope_mode.is_empty() {
            cfg.scope_mode = "readonly".into();
        }
    }
    cfg
}

fn build_supabase_backend(
    s: &cc_core::vault::Session,
) -> CmdResult<(OAuthBackend, StoredOAuthConfig)> {
    let cfg = load_stored_oauth_config(s, "supabase");
    if cfg.client_id.trim().is_empty() {
        return Err(CoreError::Validation(
            "OAuth Supabase non configuré : renseignez un Client ID (Relais ou mode direct) dans « Paramètres OAuth »."
                .into(),
        ));
    }
    let backend = if cfg.mode == "direct" {
        let sec = s
            .secrets
            .get(&oauth_secret_id("supabase"))?
            .ok_or_else(|| {
                CoreError::Validation(
                    "client_secret Supabase absent pour le mode direct : configurez-le dans « Paramètres OAuth »."
                        .into(),
                )
            })?;
        OAuthBackend::DirectConfidential {
            client_id: cfg.client_id.clone(),
            client_secret: sec,
            api_base: None,
        }
    } else {
        if cfg.relay_url.trim().is_empty() {
            return Err(CoreError::Validation(
                "URL du relais OAuth manquante : configurez-la dans « Paramètres OAuth » ou utilisez un jeton personnel."
                    .into(),
            ));
        }
        OAuthBackend::Relay {
            relay_url: cfg.relay_url.clone(),
            client_id: cfg.client_id.clone(),
        }
    };
    Ok((backend, cfg))
}

fn build_google_config(
    s: &cc_core::vault::Session,
) -> CmdResult<(GoogleOAuthConfig, StoredOAuthConfig)> {
    let cfg = load_stored_oauth_config(s, "google");
    if cfg.client_id.trim().is_empty() {
        return Err(CoreError::Validation(
            "Google OAuth non configuré : renseignez votre Client ID Desktop Google Cloud dans « Paramètres Google OAuth »."
                .into(),
        ));
    }
    let secret = s.secrets.get(&oauth_secret_id("google"))?;
    Ok((
        GoogleOAuthConfig {
            client_id: cfg.client_id.clone(),
            client_secret: secret,
            scope_mode: GmailScopeMode::parse(&cfg.scope_mode),
            auth_base: None,
            token_base: None,
        },
        cfg,
    ))
}

#[tauri::command]
pub fn account_oauth_config_get(
    state: State<'_, AppState>,
    provider: String,
) -> CmdResult<OAuthConfigView> {
    check_provider(&provider)?;
    let v = state.vault.lock();
    let s = v.session()?;
    let cfg = load_stored_oauth_config(s, &provider);
    let has_client_secret = s.secrets.get(&oauth_secret_id(&provider))?.is_some();
    let configured = if provider == "google" {
        !cfg.client_id.trim().is_empty()
    } else {
        !cfg.client_id.trim().is_empty()
            && ((cfg.mode == "relay" && !cfg.relay_url.trim().is_empty())
                || (cfg.mode == "direct" && has_client_secret))
    };
    Ok(OAuthConfigView {
        configured,
        mode: cfg.mode,
        client_id: cfg.client_id,
        relay_url: cfg.relay_url,
        redirect_uri: cfg.redirect_uri,
        loopback_port: cfg.loopback_port,
        scope_mode: if cfg.scope_mode.is_empty() {
            "readonly".into()
        } else {
            cfg.scope_mode
        },
        has_client_secret,
    })
}

#[tauri::command]
pub fn account_oauth_config_set(
    state: State<'_, AppState>,
    provider: String,
    config: OAuthConfigInput,
) -> CmdResult<OAuthConfigView> {
    check_provider(&provider)?;
    check_len(&config.client_id, 256)?;
    check_len(&config.relay_url, 512)?;
    check_len(&config.redirect_uri, 512)?;
    let mode = match (provider.as_str(), config.mode.as_str()) {
        ("supabase", "relay" | "direct") | ("google", "native") => config.mode.clone(),
        ("google", _) => "native".into(),
        _ => return Err(CoreError::Validation("mode OAuth invalide".into())),
    };
    if !config.relay_url.trim().is_empty() {
        cc_connectors::http::validate_base_url(&config.relay_url)?;
    }
    if !config.redirect_uri.trim().is_empty() {
        supabase_oauth::validate_redirect_uri(&config.redirect_uri)?;
    }
    if let Some(p) = config.loopback_port {
        if p < 1024 {
            return Err(CoreError::Validation(
                "le port local doit être ≥ 1024".into(),
            ));
        }
    }
    let scope_mode = match config.scope_mode.as_deref() {
        Some("metadata") => "metadata".to_owned(),
        _ => "readonly".to_owned(),
    };
    let stored = StoredOAuthConfig {
        mode: mode.clone(),
        client_id: config.client_id.trim().to_owned(),
        relay_url: config.relay_url.trim().trim_end_matches('/').to_owned(),
        redirect_uri: config.redirect_uri.trim().to_owned(),
        loopback_port: config.loopback_port,
        scope_mode,
    };
    {
        let v = state.vault.lock();
        let s = v.session()?;
        if let Some(sec) = config.client_secret {
            let trimmed = sec.trim();
            if !trimmed.is_empty() {
                check_len(trimmed, 4096)?;
                s.secrets
                    .put(&oauth_secret_id(&provider), &SecretValue::new(trimmed))?;
            }
        }
        profile::set_setting(
            &s.conn.lock(),
            &oauth_setting_key(&provider),
            &serde_json::to_string(&stored)?,
        )?;
        s.audit(
            "account.oauth_config",
            &provider,
            &serde_json::json!({"mode": mode}),
            "ok",
        )?;
    }
    account_oauth_config_get(state, provider)
}

// ---------------------------------------------------------------------------- Auto-refresh OAuth

enum RefreshTarget {
    Supabase(OAuthBackend),
    Google(GoogleOAuthConfig),
}

/// Renvoie un jeton actif valide pour `account_id`. Si le compte est en OAuth avec refresh token
/// et que l'expiration approche, effectue un rafraîchissement atomique sérialisé par un verrou
/// dédié (protection contre les refresh tokens rotatifs).
pub async fn ensure_fresh_account_token(
    state: &AppState,
    account_id: &str,
) -> CmdResult<SecretValue> {
    let lock = state.refresh_lock(account_id);
    let _guard = lock.lock().await;
    let (provider, token, expires_at, auth_kind, has_refresh) = {
        let v = state.vault.lock();
        let s = v.session()?;
        let provider = accounts::get(s, account_id)?.provider;
        let (tok, exp, kind, hr) = accounts::active_access_material(s, account_id)?;
        (provider, tok, exp, kind, hr)
    };
    if auth_kind != AuthKind::Oauth || !accounts::needs_refresh(expires_at.as_deref(), 300) {
        return Ok(token);
    }
    if !has_refresh {
        return Err(CoreError::Forbidden(
            "jeton OAuth expiré (aucun refresh token) : renouvelez l'accès".into(),
        ));
    }
    let (refresh_tok, target) = {
        let v = state.vault.lock();
        let s = v.session()?;
        let (rf, _) = accounts::oauth_refresh_material(s, account_id)?.ok_or_else(|| {
            CoreError::Forbidden("refresh token indisponible : renouvelez l'accès".into())
        })?;
        let t = if provider == "google" {
            RefreshTarget::Google(build_google_config(s)?.0)
        } else {
            RefreshTarget::Supabase(build_supabase_backend(s)?.0)
        };
        (rf, t)
    };
    let res = match target {
        RefreshTarget::Supabase(backend) => {
            supabase_oauth::refresh_access_token(&backend, &refresh_tok).await
        }
        RefreshTarget::Google(cfg) => google_gmail::refresh_google_token(&cfg, &refresh_tok).await,
    };
    match res {
        Ok(grant) => {
            let new_access = grant.access_token.clone();
            let v = state.vault.lock();
            accounts::apply_oauth_refresh(v.session()?, account_id, &grant)?;
            Ok(new_access)
        }
        Err(CoreError::Forbidden(msg)) => {
            let v = state.vault.lock();
            if let Ok(s) = v.session() {
                let _ = accounts::mark_credential_revoked(s, account_id, &msg);
            }
            Err(CoreError::Forbidden(msg))
        }
        Err(e) => Err(e),
    }
}

/// Tâche de fond : rafraîchit proactivement les jetons OAuth proches de l'expiration
/// (fenêtre de 10 minutes) tant que le coffre est déverrouillé.
pub fn spawn_oauth_refresher(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(240)).await;
            let state = app.state::<AppState>();
            let candidates: Vec<String> = {
                let v = state.vault.lock();
                if !v.is_unlocked() {
                    Vec::new()
                } else if let Ok(s) = v.session() {
                    accounts::list(s, None)
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|a| {
                            a.auth_kind == AuthKind::Oauth
                                && a.status == AccountStatus::Active
                                && a.has_refresh_token
                                && accounts::needs_refresh(a.expires_at.as_deref(), 600)
                        })
                        .map(|a| a.id)
                        .collect()
                } else {
                    Vec::new()
                }
            };
            for id in candidates {
                let _ = ensure_fresh_account_token(state.inner(), &id).await;
            }
        }
    });
}

// ---------------------------------------------------------------------------- Parcours OAuth PKCE

#[derive(Clone, Debug, Serialize)]
pub struct OAuthStartResponse {
    pub flow_id: String,
    pub authorize_url: String,
    pub redirect_uri: String,
}

#[derive(Clone, Debug, Serialize)]
struct OAuthFinishedEvent {
    flow_id: String,
    provider: String,
    ok: bool,
    account: Option<Account>,
    error: Option<String>,
    conflict_account_id: Option<String>,
}

fn resolve_supabase_identity(
    discovery: &Discovery,
    token: &SecretValue,
    s: &cc_core::vault::Session,
) -> (Identity, String) {
    if let Some(id) = &discovery.identity {
        let src = discovery
            .identity_source
            .clone()
            .unwrap_or_else(|| "oauth_profile".into());
        return (id.clone(), src);
    }
    if let Some((id, src)) = supabase_oauth::fallback_org_identity(&discovery.organizations) {
        return (id, src.into());
    }
    (
        Identity {
            external_id: accounts::token_identity(s, token),
            email: None,
            display_name: None,
        },
        "token_hmac".into(),
    )
}

fn callback_html(ok: bool, provider: &str, detail: &str) -> Vec<u8> {
    let label = if provider == "google" {
        "Google / Gmail"
    } else {
        "Supabase"
    };
    let (title, body) = if ok {
        (
            "Connexion autorisée".to_owned(),
            format!("Votre compte {label} est connecté dans Control Center. Vous pouvez fermer cet onglet."),
        )
    } else {
        ("Connexion interrompue".to_owned(), detail.to_owned())
    };
    let safe_body = body
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let html = format!(
        "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><title>{title}</title>\
        <style>body{{font-family:system-ui,sans-serif;background:#111318;color:#e5e7eb;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}}\
        .box{{max-width:440px;border:1px solid #2b303b;border-radius:12px;padding:24px;background:#181b22}}\
        h1{{font-size:18px;margin:0 0 8px}}p{{font-size:14px;color:#9ca3af;margin:0;line-height:1.5}}</style></head>\
        <body><div class=\"box\"><h1>{title}</h1><p>{safe_body}</p></div></body></html>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
        html.len(),
        html
    )
    .into_bytes()
}

fn wait_for_loopback_callback(
    listener: TcpListener,
    expected_state: &str,
    provider: &str,
    cancelled: &AtomicBool,
) -> cc_core::Result<String> {
    listener
        .set_nonblocking(true)
        .map_err(|e| CoreError::External(format!("boucle locale impossible : {e}")))?;
    let deadline = Instant::now() + OAUTH_FLOW_TIMEOUT;
    loop {
        if cancelled.load(Ordering::Relaxed) {
            return Err(CoreError::Validation("connexion OAuth annulée".into()));
        }
        if Instant::now() >= deadline {
            return Err(CoreError::External(
                "délai dépassé : aucune réponse OAuth reçue dans les 5 minutes".into(),
            ));
        }
        match listener.accept() {
            Ok((mut stream, _addr)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                let mut buf = [0u8; 16 * 1024];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or_default();
                let target = first_line.split_whitespace().nth(1).unwrap_or("/");
                if target.starts_with("/favicon.ico") {
                    let _ =
                        stream.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
                    continue;
                }
                let query = target.split_once('?').map_or("", |(_, q)| q);
                match supabase_oauth::parse_callback_query(query, expected_state) {
                    Ok(code) => {
                        let _ = stream.write_all(&callback_html(true, provider, ""));
                        let _ = stream.flush();
                        return Ok(code);
                    }
                    Err(e) => {
                        let _ = stream.write_all(&callback_html(false, provider, &e.to_string()));
                        let _ = stream.flush();
                        return Err(e);
                    }
                }
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(e) => {
                return Err(CoreError::External(format!("erreur callback OAuth : {e}")));
            }
        }
    }
}

enum PreparedOAuthFlow {
    Supabase {
        backend: OAuthBackend,
        cfg: StoredOAuthConfig,
    },
    Google {
        cfg_google: GoogleOAuthConfig,
        cfg: StoredOAuthConfig,
    },
}

impl PreparedOAuthFlow {
    fn stored(&self) -> &StoredOAuthConfig {
        match self {
            Self::Supabase { cfg, .. } | Self::Google { cfg, .. } => cfg,
        }
    }
}

struct OAuthFlowContext {
    provider: String,
    redirect_uri: String,
    code_verifier: SecretValue,
    effective_label: String,
    renew_account_id: Option<String>,
}

async fn complete_oauth_flow(
    app_handle: &AppHandle,
    prepared: PreparedOAuthFlow,
    code: &str,
    ctx: &OAuthFlowContext,
) -> std::result::Result<Account, (String, Option<String>)> {
    let (grant, identity, id_src, discovery) = match prepared {
        PreparedOAuthFlow::Supabase { backend, .. } => {
            let grant = supabase_oauth::exchange_code(
                &backend,
                code,
                &ctx.redirect_uri,
                ctx.code_verifier.expose(),
            )
            .await
            .map_err(|e| (e.to_string(), None))?;
            let discovery = cc_connectors::supabase::discover(grant.access_token.clone(), None)
                .await
                .map_err(|e| (e.to_string(), None))?;
            let state_ref = app_handle.state::<AppState>();
            let v = state_ref.vault.lock();
            let s = v.session().map_err(|e| (e.to_string(), None))?;
            let (id, src) = resolve_supabase_identity(&discovery, &grant.access_token, s);
            (grant, id, src, discovery)
        }
        PreparedOAuthFlow::Google { cfg_google, .. } => {
            let grant = google_gmail::exchange_google_code(
                &cfg_google,
                code,
                &ctx.redirect_uri,
                ctx.code_verifier.expose(),
            )
            .await
            .map_err(|e| (e.to_string(), None))?;
            let id = google_gmail::fetch_google_identity(None, grant.access_token.clone())
                .await
                .map_err(|e| (e.to_string(), None))?;
            let discovery = Discovery {
                identity: Some(id.clone()),
                identity_source: Some("google_userinfo".into()),
                organizations: Vec::new(),
                projects: Vec::new(),
            };
            (grant, id, "google_userinfo".into(), discovery)
        }
    };

    let state_ref = app_handle.state::<AppState>();
    let v = state_ref.vault.lock();
    let s = v.session().map_err(|e| (e.to_string(), None))?;
    if let Some(rid) = ctx.renew_account_id.as_deref() {
        accounts::renew_oauth(s, rid, &grant, &identity, &id_src)
            .and_then(|a| accounts::record_discovery(s, &a.id, &discovery))
            .map_err(|e| (e.to_string(), None))
    } else {
        let conflict_id =
            accounts::find_account_by_identity(s, &ctx.provider, &identity.external_id)
                .ok()
                .flatten()
                .map(|(id, _)| id);
        let default_marker = if ctx.provider == "google" {
            "Gmail"
        } else {
            "Supabase"
        };
        let final_label = identity
            .email
            .as_deref()
            .filter(|_| ctx.effective_label == default_marker)
            .unwrap_or(&ctx.effective_label);
        accounts::create_oauth(s, &ctx.provider, final_label, &grant, &identity, &id_src)
            .and_then(|a| accounts::record_discovery(s, &a.id, &discovery))
            .map_err(|e| (e.to_string(), conflict_id))
    }
}

#[tauri::command]
pub async fn account_oauth_start(
    app: AppHandle,
    state: State<'_, AppState>,
    provider: String,
    label: Option<String>,
    renew_account_id: Option<String>,
) -> CmdResult<OAuthStartResponse> {
    check_provider(&provider)?;
    let (prepared, effective_label) = {
        let v = state.vault.lock();
        let s = v.session()?;
        let prepared = if provider == "google" {
            let (cfg_google, cfg) = build_google_config(s)?;
            PreparedOAuthFlow::Google { cfg_google, cfg }
        } else {
            let (backend, cfg) = build_supabase_backend(s)?;
            PreparedOAuthFlow::Supabase { backend, cfg }
        };
        let default_label = if provider == "google" {
            "Gmail"
        } else {
            "Supabase"
        };
        let lbl = if let Some(ref rid) = renew_account_id {
            accounts::get(s, rid)?.label
        } else {
            let trimmed = label.as_deref().unwrap_or("").trim();
            if trimmed.is_empty() {
                default_label.to_owned()
            } else {
                check_len(trimmed, 80)?;
                trimmed.to_owned()
            }
        };
        s.audit(
            "account.oauth_start",
            renew_account_id.as_deref().unwrap_or(""),
            &serde_json::json!({"provider": provider, "mode": prepared.stored().mode}),
            "ok",
        )?;
        (prepared, lbl)
    };

    let cfg = prepared.stored();
    let bind_addr: SocketAddr = ([127, 0, 0, 1], cfg.loopback_port.unwrap_or(0)).into();
    let listener = TcpListener::bind(bind_addr).map_err(|e| {
        CoreError::External(format!(
            "impossible d'ouvrir le port de retour local 127.0.0.1 : {e}"
        ))
    })?;
    let port = listener
        .local_addr()
        .map_err(|e| CoreError::External(e.to_string()))?
        .port();
    let redirect_uri = if cfg.redirect_uri.trim().is_empty() {
        format!("http://127.0.0.1:{port}/callback")
    } else {
        cfg.redirect_uri.clone()
    };
    let pkce = supabase_oauth::generate_pkce();
    let authorize_url = match &prepared {
        PreparedOAuthFlow::Supabase { backend, .. } => supabase_oauth::build_authorize_url(
            None,
            backend.client_id(),
            &redirect_uri,
            &pkce.state,
            &pkce.code_challenge,
            None,
            None,
        )?,
        PreparedOAuthFlow::Google { cfg_google, .. } => google_gmail::build_google_authorize_url(
            cfg_google,
            &redirect_uri,
            &pkce.state,
            &pkce.code_challenge,
        )?,
    };

    let flow_id = new_id();
    let cancelled = Arc::new(AtomicBool::new(false));
    state
        .oauth_flows
        .lock()
        .insert(flow_id.clone(), cancelled.clone());

    let app_handle = app.clone();
    let flow_id_task = flow_id.clone();
    let expected_state = pkce.state;
    let flow_ctx = OAuthFlowContext {
        provider: provider.clone(),
        redirect_uri: redirect_uri.clone(),
        code_verifier: SecretValue::new(pkce.code_verifier.as_str()),
        effective_label,
        renew_account_id,
    };

    tauri::async_runtime::spawn(async move {
        let state_ref = app_handle.state::<AppState>();
        let prov_cb = flow_ctx.provider.clone();
        let cb_res = tokio::task::spawn_blocking(move || {
            wait_for_loopback_callback(listener, &expected_state, &prov_cb, &cancelled)
        })
        .await
        .map_err(|e| CoreError::External(format!("tâche callback interrompue : {e}")))
        .and_then(|r| r);

        let outcome = match cb_res {
            Err(e) => Err((e.to_string(), None)),
            Ok(code) => complete_oauth_flow(&app_handle, prepared, &code, &flow_ctx).await,
        };

        state_ref.oauth_flows.lock().remove(&flow_id_task);
        let payload = match outcome {
            Ok(account) => OAuthFinishedEvent {
                flow_id: flow_id_task,
                provider: flow_ctx.provider,
                ok: true,
                account: Some(account),
                error: None,
                conflict_account_id: None,
            },
            Err((err, conflict_account_id)) => OAuthFinishedEvent {
                flow_id: flow_id_task,
                provider: flow_ctx.provider,
                ok: false,
                account: None,
                error: Some(err),
                conflict_account_id,
            },
        };
        let _ = app_handle.emit("oauth-account-finished", payload);
    });

    Ok(OAuthStartResponse {
        flow_id,
        authorize_url,
        redirect_uri,
    })
}

#[tauri::command]
pub fn account_oauth_cancel(state: State<'_, AppState>, flow_id: String) -> CmdResult<()> {
    state.vault.lock().session()?;
    if let Some(flag) = state.oauth_flows.lock().remove(&flow_id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

// ---------------------------------------------------------------------------- Assistant Gmail (Lot 2)

#[derive(Clone, Debug, Serialize)]
pub struct GmailEmailCandidate {
    pub email: String,
    pub already_connected_account: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct GmailProjectCandidate {
    pub project_ref: String,
    pub email_hint: Option<String>,
    pub category: String,
    pub date: Option<String>,
    pub already_known_project_name: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct GmailDiscoveryView {
    pub account_id: String,
    pub scope_mode: GmailScopeMode,
    pub messages_scanned: usize,
    pub supabase_messages_found: usize,
    pub email_candidates: Vec<GmailEmailCandidate>,
    pub project_candidates: Vec<GmailProjectCandidate>,
}

/// Recherche en mémoire volatile uniquement les indices de comptes/projets Supabase dans Gmail.
/// Aucune donnée d'e-mail n'est écrite en base ; aucune connexion automatique à Supabase n'est effectuée.
#[tauri::command]
pub async fn gmail_discover_supabase(
    state: State<'_, AppState>,
    account_id: String,
) -> CmdResult<GmailDiscoveryView> {
    let (account_email, scope_mode) = {
        let v = state.vault.lock();
        let s = v.session()?;
        let acc = accounts::get(s, &account_id)?;
        if acc.provider != "google" {
            return Err(CoreError::Validation(
                "ce compte n'est pas un compte Google / Gmail".into(),
            ));
        }
        let mode = if acc
            .scopes
            .iter()
            .any(|sc| sc.contains("gmail.metadata") && !sc.contains("gmail.readonly"))
        {
            GmailScopeMode::Metadata
        } else {
            GmailScopeMode::Readonly
        };
        (acc.identity.and_then(|i| i.email), mode)
    };

    let token = ensure_fresh_account_token(&state, &account_id).await?;
    let report = match google_gmail::discover_supabase_hints(
        token,
        scope_mode,
        account_email.as_deref(),
        None,
    )
    .await
    {
        Ok(r) => r,
        Err(CoreError::Forbidden(m)) => {
            let v = state.vault.lock();
            if let Ok(s) = v.session() {
                let _ = accounts::mark_credential_revoked(s, &account_id, &m);
            }
            return Err(CoreError::Forbidden(m));
        }
        Err(e) => return Err(e),
    };

    let v = state.vault.lock();
    let s = v.session()?;
    let supa_accounts = accounts::list(s, Some("supabase"))?;
    let supa_projects = accounts::projects(s, None)?;

    let email_candidates = report
        .detected_emails
        .into_iter()
        .map(|email| {
            let existing = supa_accounts
                .iter()
                .find(|a| {
                    a.identity
                        .as_ref()
                        .and_then(|i| i.email.as_deref())
                        .is_some_and(|e| e.eq_ignore_ascii_case(&email))
                })
                .map(|a| a.label.clone());
            GmailEmailCandidate {
                email,
                already_connected_account: existing,
            }
        })
        .collect();

    let project_candidates = report
        .detected_projects
        .into_iter()
        .map(|d: DetectedDashboardRef| {
            let existing = supa_projects
                .iter()
                .find(|p| p.provider == "supabase" && p.external_ref == d.project_ref)
                .map(|p| p.name.clone());
            GmailProjectCandidate {
                project_ref: d.project_ref,
                email_hint: d.email_hint,
                category: d.category,
                date: d.date,
                already_known_project_name: existing,
            }
        })
        .collect();

    s.audit(
        "gmail.discover",
        &account_id,
        &serde_json::json!({
            "scanned": report.messages_scanned,
            "found": report.supabase_messages_found
        }),
        "ok",
    )?;

    Ok(GmailDiscoveryView {
        account_id,
        scope_mode: report.scope_mode,
        messages_scanned: report.messages_scanned,
        supabase_messages_found: report.supabase_messages_found,
        email_candidates,
        project_candidates,
    })
}

// ---------------------------------------------------------------------------- Comptes & Projets

#[tauri::command]
pub fn accounts_list(
    state: State<'_, AppState>,
    provider: Option<String>,
) -> CmdResult<Vec<Account>> {
    let v = state.vault.lock();
    accounts::list(v.session()?, provider.as_deref())
}

/// Rattache les connecteurs Supabase existants (jeton par application). Idempotent.
#[tauri::command]
pub fn accounts_import_legacy(state: State<'_, AppState>) -> CmdResult<usize> {
    let v = state.vault.lock();
    accounts::import_legacy_supabase(v.session()?)
}

#[tauri::command]
pub fn accounts_projects(
    state: State<'_, AppState>,
    account_id: Option<String>,
) -> CmdResult<Vec<ProjectView>> {
    let v = state.vault.lock();
    accounts::projects(v.session()?, account_id.as_deref())
}

/// Connecte un compte par jeton personnel : le jeton est d'abord vérifié auprès du fournisseur
/// (organisations et projets), puis enregistré. Les autres comptes ne sont pas touchés.
#[tauri::command]
pub async fn account_connect_pat(
    state: State<'_, AppState>,
    provider: String,
    label: String,
    token: String,
) -> CmdResult<Account> {
    if provider != "supabase" {
        return Err(CoreError::Validation(
            "la connexion par jeton personnel est réservée à Supabase".into(),
        ));
    }
    check_len(&label, 200)?;
    check_len(&token, 16 * 1024)?;
    let token = SecretValue::new(token.trim());
    let discovery = cc_connectors::supabase::discover(token.clone(), None).await?;
    let v = state.vault.lock();
    let s = v.session()?;
    let identity = discovery.identity.clone().unwrap_or_else(|| Identity {
        external_id: accounts::token_identity(s, &token),
        email: None,
        display_name: None,
    });
    let acc = accounts::create(s, &provider, &label, AuthKind::Pat, &token, &identity)?;
    accounts::record_discovery(s, &acc.id, &discovery)
}

/// Relit les organisations et projets d'un compte (avec refresh OAuth automatique si besoin).
#[tauri::command]
pub async fn account_refresh(state: State<'_, AppState>, id: String) -> CmdResult<Account> {
    let provider = {
        let v = state.vault.lock();
        accounts::get(v.session()?, &id)?.provider
    };
    let token = match ensure_fresh_account_token(&state, &id).await {
        Ok(t) => t,
        Err(CoreError::Forbidden(_)) => {
            let v = state.vault.lock();
            return accounts::get(v.session()?, &id);
        }
        Err(e) => return Err(e),
    };
    let result = if provider == "google" {
        google_gmail::fetch_google_identity(None, token)
            .await
            .map(|id_info| Discovery {
                identity: Some(id_info),
                identity_source: Some("google_userinfo".into()),
                organizations: Vec::new(),
                projects: Vec::new(),
            })
    } else {
        cc_connectors::supabase::discover(token, None).await
    };
    let v = state.vault.lock();
    let s = v.session()?;
    match result {
        Ok(d) => accounts::record_discovery(s, &id, &d),
        Err(CoreError::Forbidden(m)) => {
            accounts::mark_credential_revoked(s, &id, &m)?;
            accounts::get(s, &id)
        }
        Err(e) => {
            accounts::set_status(s, &id, AccountStatus::Error, Some(&e.to_string()))?;
            accounts::get(s, &id)
        }
    }
}

/// Renouvelle l'accès d'un compte avec un nouveau jeton personnel (même compte, aucun doublon créé).
#[tauri::command]
pub async fn account_renew_pat(
    state: State<'_, AppState>,
    id: String,
    token: String,
) -> CmdResult<Account> {
    check_len(&token, 16 * 1024)?;
    let token = SecretValue::new(token.trim());
    let discovery = cc_connectors::supabase::discover(token.clone(), None).await?;
    let v = state.vault.lock();
    let s = v.session()?;
    let acc = accounts::get(s, &id)?;
    if acc.provider != "supabase" {
        return Err(CoreError::Validation(
            "renouvellement par PAT réservé à Supabase".into(),
        ));
    }
    let identity = discovery.identity.clone().unwrap_or_else(|| Identity {
        external_id: accounts::token_identity(s, &token),
        email: None,
        display_name: None,
    });
    accounts::renew(s, &id, &token, &identity)?;
    accounts::record_discovery(s, &id, &discovery)
}

#[tauri::command]
pub fn account_rename(state: State<'_, AppState>, id: String, label: String) -> CmdResult<Account> {
    check_len(&label, 200)?;
    let v = state.vault.lock();
    accounts::rename(v.session()?, &id, &label)
}

/// Déconnecte UN compte (ré-authentification requise) et tente une révocation OAuth distante.
#[tauri::command]
pub async fn account_disconnect(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let (provider, revoke_backend, tokens_to_revoke) = {
        let v = state.vault.lock();
        let s = v.session()?;
        let acc = accounts::get(s, &id)?;
        let tokens = if acc.auth_kind == AuthKind::Oauth {
            accounts::revocation_tokens(s, &id)?
        } else {
            Vec::new()
        };
        let backend = if acc.provider == "supabase" && !tokens.is_empty() {
            build_supabase_backend(s).ok().map(|(b, _)| b)
        } else {
            None
        };
        accounts::disconnect(s, &id)?;
        (acc.provider, backend, tokens)
    };
    if provider == "google" {
        for tok in tokens_to_revoke {
            let _ = google_gmail::revoke_google_token(None, &tok).await;
        }
    } else if let Some(backend) = revoke_backend {
        for tok in tokens_to_revoke {
            let _ = supabase_oauth::revoke_token(&backend, &tok).await;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------- Rattachement Application ↔ Projet

#[tauri::command]
pub fn app_connection_get(
    state: State<'_, AppState>,
    app_id: String,
    provider: String,
) -> CmdResult<Option<AppConnection>> {
    if provider != "supabase" {
        return Err(CoreError::Validation(
            "rattachement par projet réservé à Supabase".into(),
        ));
    }
    let v = state.vault.lock();
    let s = v.session()?;
    apps::authorize(s, &app_id, Action::View, Role::Owner)?;
    accounts::app_connection(s, &app_id, &provider)
}

#[tauri::command]
pub fn app_link_project(
    state: State<'_, AppState>,
    app_id: String,
    project_id: String,
    account_id: Option<String>,
) -> CmdResult<AppConnection> {
    let v = state.vault.lock();
    let s = v.session()?;
    apps::authorize(s, &app_id, Action::View, Role::Owner)?;
    accounts::link_app(s, &app_id, &project_id, account_id.as_deref())
}

#[tauri::command]
pub fn app_unlink_project(
    state: State<'_, AppState>,
    app_id: String,
    provider: String,
) -> CmdResult<()> {
    if provider != "supabase" {
        return Err(CoreError::Validation(
            "rattachement par projet réservé à Supabase".into(),
        ));
    }
    let v = state.vault.lock();
    let s = v.session()?;
    apps::authorize(s, &app_id, Action::View, Role::Owner)?;
    accounts::unlink_app(s, &app_id, &provider)
}
