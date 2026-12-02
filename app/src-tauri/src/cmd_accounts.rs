//! Commandes : comptes externes multiples (page Intégrations).
//! Le verrou du coffre est relâché avant tout appel réseau ; aucun jeton ne repart vers l'interface.
use crate::state::{AppState, CmdResult};
use cc_core::accounts::{self, Account, AccountStatus, AuthKind, Identity, ProjectView};
use cc_core::secrets::SecretValue;
use cc_core::CoreError;
use tauri::State;

fn check_len(s: &str, max: usize) -> CmdResult<()> {
    if s.len() > max {
        Err(CoreError::Validation("valeur trop longue".into()))
    } else {
        Ok(())
    }
}

fn check_provider(p: &str) -> CmdResult<()> {
    if p == "supabase" {
        Ok(())
    } else {
        Err(CoreError::Validation(format!(
            "fournisseur non pris en charge : {p}"
        )))
    }
}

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
    check_provider(&provider)?;
    check_len(&label, 200)?;
    check_len(&token, 16 * 1024)?;
    let token = SecretValue::new(token.trim());
    let identity = {
        let v = state.vault.lock();
        let s = v.session()?;
        Identity {
            external_id: accounts::token_identity(s, &token),
            email: None,
            display_name: None,
        }
    };
    let discovery = cc_connectors::supabase::discover(token.clone(), None).await?;
    let v = state.vault.lock();
    let s = v.session()?;
    let acc = accounts::create(s, &provider, &label, AuthKind::Pat, &token, &identity)?;
    accounts::record_discovery(s, &acc.id, &discovery)
}

/// Relit les organisations et projets d'un compte. Jeton refusé → compte marqué révoqué.
#[tauri::command]
pub async fn account_refresh(state: State<'_, AppState>, id: String) -> CmdResult<Account> {
    let token = {
        let v = state.vault.lock();
        accounts::token(v.session()?, &id)?
    };
    let result = cc_connectors::supabase::discover(token, None).await;
    let v = state.vault.lock();
    let s = v.session()?;
    match result {
        Ok(d) => accounts::record_discovery(s, &id, &d),
        Err(CoreError::Forbidden(m)) => {
            accounts::set_status(s, &id, AccountStatus::Revoked, Some(&m))?;
            accounts::get(s, &id)
        }
        Err(e) => {
            accounts::set_status(s, &id, AccountStatus::Error, Some(&e.to_string()))?;
            accounts::get(s, &id)
        }
    }
}

/// Renouvelle l'accès d'un compte avec un nouveau jeton (même compte, aucun doublon créé).
#[tauri::command]
pub async fn account_renew_pat(
    state: State<'_, AppState>,
    id: String,
    token: String,
) -> CmdResult<Account> {
    check_len(&token, 16 * 1024)?;
    let token = SecretValue::new(token.trim());
    let identity = {
        let v = state.vault.lock();
        let s = v.session()?;
        accounts::get(s, &id)?;
        Identity {
            external_id: accounts::token_identity(s, &token),
            email: None,
            display_name: None,
        }
    };
    let discovery = cc_connectors::supabase::discover(token.clone(), None).await?;
    let v = state.vault.lock();
    let s = v.session()?;
    accounts::renew(s, &id, &token, &identity)?;
    accounts::record_discovery(s, &id, &discovery)
}

#[tauri::command]
pub fn account_rename(state: State<'_, AppState>, id: String, label: String) -> CmdResult<Account> {
    check_len(&label, 200)?;
    let v = state.vault.lock();
    accounts::rename(v.session()?, &id, &label)
}

/// Déconnecte UN compte (ré-authentification requise).
#[tauri::command]
pub fn account_disconnect(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let v = state.vault.lock();
    accounts::disconnect(v.session()?, &id)
}
