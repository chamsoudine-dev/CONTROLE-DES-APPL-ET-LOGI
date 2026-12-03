//! État partagé de l'application.
use cc_core::policy::Confirmations;
use cc_core::vault::Vault;
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub struct AppState {
    pub vault: Mutex<Vault>,
    /// Jetons de confirmation des écritures (aperçu → confirmation, usage unique).
    pub confirmations: Confirmations,
    /// Dernier état connu du quota GitHub.
    pub rate: Mutex<Option<cc_connectors::github::RateState>>,
    /// Flux OAuth en cours d'attente sur la boucle locale (`flow_id` → drapeau d'annulation).
    pub oauth_flows: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Verrous par compte pour sérialiser les rafraîchissements de jetons rotatifs.
    pub account_refresh_locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl AppState {
    pub fn new(vault: Vault) -> Self {
        Self {
            vault: Mutex::new(vault),
            confirmations: Confirmations::default(),
            rate: Mutex::new(None),
            oauth_flows: Mutex::new(HashMap::new()),
            account_refresh_locks: Mutex::new(HashMap::new()),
        }
    }

    pub fn refresh_lock(&self, account_id: &str) -> Arc<tokio::sync::Mutex<()>> {
        let mut map = self.account_refresh_locks.lock();
        map.entry(account_id.to_owned())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
            .clone()
    }
}

/// Résultat des commandes : `CoreError` est sérialisé en `{code, message}` pour l'interface.
pub type CmdResult<T> = Result<T, cc_core::CoreError>;
