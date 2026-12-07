//! Activation de Control Center par clé de licence (version commerciale).
//!
//! Les versions de vente embarquent, au moment de la construction :
//! - `CC_ACTIVATION_PUBKEYS` : la ou les clés publiques de licence du vendeur (PASERK
//!   `k4.public.…`, séparées par des virgules ou des retours à la ligne) ;
//! - `CC_ACTIVATION_PRODUCT_ID` : l'identifiant du produit « Control Center » créé dans la page
//!   Licences du vendeur.
//!
//! Au premier lancement, l'acheteur colle la licence reçue après son achat. Elle est vérifiée
//! **hors ligne** (signature Ed25519, produit, dates) et enregistrée dans le dossier de données.
//! Sans licence valide, le coffre ne peut être ni créé ni déverrouillé.
//!
//! Révocation : si `CC_ACTIVATION_REVOCATION_URL` est fournie (URL de la liste publiée depuis
//! Licences → Révocations), la liste signée est téléchargée au démarrage et conservée ; une
//! licence révoquée (remboursement, clé partagée publiquement) cesse alors de fonctionner. Hors
//! ligne, la dernière liste connue s'applique.
//!
//! Sans clé publique embarquée (constructions de développement), l'activation n'est pas exigée.
use crate::state::CmdResult;
use cc_core::CoreError;
use cc_license::{LicenseClaims, LicenseKind, PublicKey, RevocationList, Verifier};
use parking_lot::Mutex;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use time::OffsetDateTime;

const FILE: &str = "activation.json";
const REVOCATIONS_FILE: &str = "activation-revocations.token";
const MAX_REVOCATIONS: usize = 4 * 1024 * 1024;
const MAX_KEY_LEN: usize = 16 * 1024;

/// Configuration embarquée au moment de la construction.
#[derive(Clone, Debug, Default)]
pub struct ActivationConfig {
    pub keys: Vec<PublicKey>,
    pub product_id: Option<String>,
    /// URL HTTPS de la liste de révocation signée (facultative).
    pub revocation_url: Option<String>,
}

impl ActivationConfig {
    pub fn parse(pubkeys: Option<&str>, product_id: Option<&str>) -> Self {
        let keys = pubkeys
            .unwrap_or_default()
            .split([',', '\n', ' '])
            .map(str::trim)
            .filter(|k| !k.is_empty())
            .filter_map(|k| PublicKey::from_paserk(k).ok())
            .collect();
        Self {
            keys,
            product_id: product_id
                .map(str::trim)
                .filter(|p| !p.is_empty())
                .map(str::to_owned),
            revocation_url: None,
        }
    }

    pub fn with_revocation_url(mut self, url: Option<&str>) -> Self {
        self.revocation_url = url
            .map(str::trim)
            .filter(|u| u.starts_with("https://") && u.len() < 2048)
            .map(str::to_owned);
        self
    }

    pub fn embedded() -> Self {
        Self::parse(
            option_env!("CC_ACTIVATION_PUBKEYS"),
            option_env!("CC_ACTIVATION_PRODUCT_ID"),
        )
        .with_revocation_url(option_env!("CC_ACTIVATION_REVOCATION_URL"))
    }

    /// Activation exigée seulement si une clé publique a été embarquée.
    pub fn required(&self) -> bool {
        !self.keys.is_empty()
    }

    /// Vérifie une licence : signature, dates, puis produit attendu.
    pub fn verify(&self, raw: &str, now: OffsetDateTime) -> CmdResult<LicenseClaims> {
        let token: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
        if token.is_empty() {
            return Err(CoreError::Validation(
                "collez la clé de licence reçue après l'achat".into(),
            ));
        }
        if token.len() > MAX_KEY_LEN {
            return Err(CoreError::Validation("clé de licence trop longue".into()));
        }
        if !token.starts_with("v4.public.") {
            return Err(CoreError::Validation(
                "ce n'est pas une clé de licence Control Center (elle commence par « v4.public. »)"
                    .into(),
            ));
        }
        let claims = Verifier::new(self.keys.clone())
            .verify(&token, now)
            .map_err(|e| {
                CoreError::Validation(match e {
                    cc_license::LicenseError::Expired => {
                        "cette licence a expiré : renouvelez-la auprès du vendeur".into()
                    }
                    cc_license::LicenseError::NotYetValid => {
                        "cette licence n'est pas encore valide".into()
                    }
                    _ => {
                        "clé de licence invalide (signature non reconnue ou clé incomplète)".into()
                    }
                })
            })?;
        if let Some(p) = &self.product_id {
            if &claims.product_id != p {
                return Err(CoreError::Validation(format!(
                    "cette licence concerne « {} », pas Control Center",
                    claims.product_name
                )));
            }
        }
        Ok(claims)
    }
}

/// État géré par Tauri.
pub struct Activation {
    cfg: ActivationConfig,
    dir: OnceLock<PathBuf>,
    token: Mutex<Option<String>>,
    revoked: Mutex<Option<RevocationList>>,
}

impl Activation {
    pub fn new(cfg: ActivationConfig) -> Self {
        Self {
            cfg,
            dir: OnceLock::new(),
            token: Mutex::new(None),
            revoked: Mutex::new(None),
        }
    }

    /// Applique une liste de révocation signée (refusée si plus ancienne que celle connue).
    fn apply_revocations(&self, token: &str) -> CmdResult<()> {
        let list = Verifier::new(self.cfg.keys.clone())
            .verify_revocation_list(token.trim())
            .map_err(|_| CoreError::Validation("liste de révocation invalide".into()))?;
        let mut cur = self.revoked.lock();
        if cur.as_ref().is_some_and(|c| list.seq < c.seq) {
            return Err(CoreError::Validation(
                "liste de révocation plus ancienne que la liste connue".into(),
            ));
        }
        if let Some(dir) = self.dir.get() {
            let _ = std::fs::create_dir_all(dir);
            let _ = std::fs::write(dir.join(REVOCATIONS_FILE), token.trim());
        }
        *cur = Some(list);
        Ok(())
    }

    /// Télécharge la liste de révocation publiée par le vendeur (au démarrage, en arrière-plan).
    /// En cas d'échec (hors ligne…), la dernière liste connue reste appliquée.
    pub async fn refresh_revocations(&self) -> CmdResult<()> {
        let Some(url) = self
            .cfg
            .revocation_url
            .clone()
            .filter(|_| self.cfg.required())
        else {
            return Ok(());
        };
        let client = reqwest::Client::builder()
            .https_only(true)
            .timeout(std::time::Duration::from_secs(20))
            .user_agent(concat!("ControlCenter/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| CoreError::External(e.to_string()))?;
        let mut resp = client
            .get(&url)
            .send()
            .await
            .map_err(|_| CoreError::External("liste de révocation injoignable".into()))?;
        if !resp.status().is_success() {
            return Err(CoreError::External(format!(
                "liste de révocation : HTTP {}",
                resp.status()
            )));
        }
        let mut body = Vec::new();
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|_| CoreError::External("téléchargement interrompu".into()))?
        {
            body.extend_from_slice(&chunk);
            if body.len() > MAX_REVOCATIONS {
                return Err(CoreError::External(
                    "liste de révocation trop volumineuse".into(),
                ));
            }
        }
        self.apply_revocations(&String::from_utf8_lossy(&body))
    }

    /// Lit la licence enregistrée (appelé au démarrage).
    pub fn load(&self, dir: &Path) {
        let _ = self.dir.set(dir.to_path_buf());
        if let Ok(t) = std::fs::read_to_string(dir.join(REVOCATIONS_FILE)) {
            let _ = self.apply_revocations(&t);
        }
        let saved = std::fs::read(dir.join(FILE))
            .ok()
            .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
            .and_then(|v| v["token"].as_str().map(str::to_owned));
        *self.token.lock() = saved;
    }

    fn current(&self, now: OffsetDateTime) -> (Option<LicenseClaims>, Option<String>) {
        match self.token.lock().as_deref() {
            None => (None, None),
            Some(t) => match self.cfg.verify(t, now) {
                Ok(c)
                    if self
                        .revoked
                        .lock()
                        .as_ref()
                        .is_some_and(|r| r.is_revoked(&c.id)) =>
                {
                    (
                        None,
                        Some(
                            "cette licence a été révoquée par le vendeur : contactez le support"
                                .into(),
                        ),
                    )
                }
                Ok(c) => (Some(c), None),
                Err(e) => (None, Some(e.to_string())),
            },
        }
    }

    /// Refuse l'accès au coffre tant que l'application n'est pas activée.
    pub fn ensure(&self) -> CmdResult<()> {
        self.ensure_at(OffsetDateTime::now_utc())
    }

    fn ensure_at(&self, now: OffsetDateTime) -> CmdResult<()> {
        if !self.cfg.required() || self.current(now).0.is_some() {
            return Ok(());
        }
        Err(CoreError::Forbidden(
            "Control Center n'est pas activé : saisissez votre clé de licence".into(),
        ))
    }

    pub fn status(&self, now: OffsetDateTime) -> ActivationStatus {
        let (claims, error) = self.current(now);
        ActivationStatus {
            required: self.cfg.required(),
            active: !self.cfg.required() || claims.is_some(),
            licensee: claims.as_ref().map(|c| c.customer_name.clone()),
            kind: claims.as_ref().map(|c| c.kind),
            expires_at: claims.as_ref().and_then(|c| c.expires_at).and_then(|d| {
                d.format(&time::format_description::well_known::Rfc3339)
                    .ok()
            }),
            license_id: claims.as_ref().map(|c| c.id.chars().take(8).collect()),
            error,
        }
    }

    fn save(&self, token: Option<&str>) -> CmdResult<()> {
        let dir = self
            .dir
            .get()
            .ok_or_else(|| CoreError::Io("dossier de données introuvable".into()))?;
        let path = dir.join(FILE);
        match token {
            Some(t) => {
                std::fs::create_dir_all(dir).map_err(|e| CoreError::Io(e.to_string()))?;
                let tmp = dir.join(format!("{FILE}.tmp"));
                std::fs::write(&tmp, serde_json::json!({ "token": t }).to_string())
                    .and_then(|()| std::fs::rename(&tmp, &path))
                    .map_err(|e| CoreError::Io(format!("enregistrement impossible : {e}")))?;
            }
            None => {
                let _ = std::fs::remove_file(path);
            }
        }
        *self.token.lock() = token.map(str::to_owned);
        Ok(())
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ActivationStatus {
    /// Version commerciale : une licence est exigée.
    pub required: bool,
    /// L'application peut être utilisée (licence valide, ou activation non exigée).
    pub active: bool,
    pub licensee: Option<String>,
    pub kind: Option<LicenseKind>,
    pub expires_at: Option<String>,
    /// Début de l'identifiant de licence (pour le support).
    pub license_id: Option<String>,
    /// Licence enregistrée mais devenue invalide (ex. expirée).
    pub error: Option<String>,
}

#[tauri::command]
pub fn activation_status(activation: tauri::State<'_, Activation>) -> ActivationStatus {
    activation.status(OffsetDateTime::now_utc())
}

#[tauri::command]
pub fn activation_activate(
    activation: tauri::State<'_, Activation>,
    key: String,
) -> CmdResult<ActivationStatus> {
    if key.len() > MAX_KEY_LEN {
        return Err(CoreError::Validation("clé de licence trop longue".into()));
    }
    let now = OffsetDateTime::now_utc();
    activation.cfg.verify(&key, now)?;
    let token: String = key.chars().filter(|c| !c.is_whitespace()).collect();
    activation.save(Some(&token))?;
    Ok(activation.status(now))
}

/// Retire la licence de cet ordinateur (ex. pour la transférer sur un autre).
#[tauri::command]
pub fn activation_deactivate(
    activation: tauri::State<'_, Activation>,
) -> CmdResult<ActivationStatus> {
    activation.save(None)?;
    Ok(activation.status(OffsetDateTime::now_utc()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use cc_license::{issue, SigningKeyPair};
    use time::Duration;

    fn now() -> OffsetDateTime {
        OffsetDateTime::from_unix_timestamp(1_900_000_000).unwrap()
    }

    fn license(kp: &SigningKeyPair, product: &str, exp: Option<OffsetDateTime>) -> String {
        let mut c = LicenseClaims::new(
            product,
            "Control Center",
            "cust",
            "Awa Diallo",
            if exp.is_some() {
                LicenseKind::Subscription
            } else {
                LicenseKind::Perpetual
            },
            now() - Duration::days(1),
            exp,
        );
        c.features = vec![];
        issue(kp, &c).unwrap()
    }

    fn cfg(kp: &SigningKeyPair) -> ActivationConfig {
        ActivationConfig::parse(Some(&kp.public_key().to_paserk()), Some("prod-cc"))
    }

    #[test]
    fn not_required_without_embedded_key() {
        let c = ActivationConfig::parse(None, None);
        assert!(!c.required());
        let a = Activation::new(c);
        assert!(a.ensure().is_ok());
        assert!(a.status(now()).active);
        // Une clé mal formée n'active pas l'exigence par erreur… ni ne casse le démarrage.
        assert!(!ActivationConfig::parse(Some("pas-une-cle"), Some("x")).required());
    }

    #[test]
    fn verifies_signature_product_and_dates() {
        let kp = SigningKeyPair::generate();
        let c = cfg(&kp);
        let ok = license(&kp, "prod-cc", None);
        // Retours à la ligne et espaces tolérés (copier-coller depuis un e-mail).
        let wrapped = format!("  {}\n{}  ", &ok[..40], &ok[40..]);
        assert_eq!(
            c.verify(&wrapped, now()).unwrap().customer_name,
            "Awa Diallo"
        );

        assert!(c
            .verify(&license(&kp, "autre-produit", None), now())
            .unwrap_err()
            .to_string()
            .contains("pas Control Center"));
        let other = SigningKeyPair::generate();
        assert!(
            c.verify(&license(&other, "prod-cc", None), now()).is_err(),
            "autre vendeur"
        );
        let expired = license(&kp, "prod-cc", Some(now() - Duration::hours(1)));
        assert!(c
            .verify(&expired, now())
            .unwrap_err()
            .to_string()
            .contains("expiré"));
        assert!(c.verify("ABCD-EFGH", now()).is_err());
        assert!(c.verify("", now()).is_err());
    }

    #[test]
    fn blocks_until_activated_and_persists() {
        let kp = SigningKeyPair::generate();
        let dir = std::env::temp_dir().join(format!("cc-activation-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let a = Activation::new(cfg(&kp));
        a.load(&dir);
        assert!(a.ensure_at(now()).is_err());
        let st = a.status(now());
        assert!(st.required && !st.active);

        let tok = license(&kp, "prod-cc", None);
        a.cfg.verify(&tok, now()).unwrap();
        a.save(Some(&tok)).unwrap();
        assert!(a.ensure_at(now()).is_ok());

        // Redémarrage : la licence est relue depuis le disque.
        let b = Activation::new(cfg(&kp));
        b.load(&dir);
        let st = b.status(now());
        assert!(st.active);
        assert_eq!(st.licensee.as_deref(), Some("Awa Diallo"));

        b.save(None).unwrap();
        assert!(b.ensure_at(now()).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn revoked_license_stops_working_and_rollback_is_refused() {
        use cc_license::sign_revocation_list;
        let kp = SigningKeyPair::generate();
        let dir = std::env::temp_dir().join(format!("cc-activation-rev-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let a = Activation::new(cfg(&kp));
        a.load(&dir);
        let tok = license(&kp, "prod-cc", None);
        let id = a.cfg.verify(&tok, now()).unwrap().id;
        a.save(Some(&tok)).unwrap();
        assert!(a.ensure_at(now()).is_ok());

        let list = |seq: u64, ids: &[&str]| {
            sign_revocation_list(
                &kp,
                &RevocationList {
                    seq,
                    issued_at: now(),
                    revoked: ids.iter().map(|s| (*s).to_owned()).collect(),
                },
            )
            .unwrap()
        };
        a.apply_revocations(&list(2, &[&id])).unwrap();
        assert!(a.ensure_at(now()).is_err());
        assert!(a.status(now()).error.unwrap().contains("révoquée"));
        // Une liste plus ancienne (rejeu) ne peut pas lever la révocation.
        assert!(a.apply_revocations(&list(1, &[])).is_err());
        // Liste signée par un autre vendeur : refusée.
        let other = SigningKeyPair::generate();
        let forged = sign_revocation_list(
            &other,
            &RevocationList {
                seq: 9,
                issued_at: now(),
                revoked: std::collections::BTreeSet::default(),
            },
        )
        .unwrap();
        assert!(a.apply_revocations(&forged).is_err());

        // Redémarrage hors ligne : la liste conservée s'applique toujours.
        let b = Activation::new(cfg(&kp));
        b.load(&dir);
        assert!(b.ensure_at(now()).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn revocation_url_must_be_https() {
        let c = ActivationConfig::parse(None, None);
        assert!(c
            .clone()
            .with_revocation_url(Some("http://x"))
            .revocation_url
            .is_none());
        assert!(c
            .with_revocation_url(Some("https://raw.githubusercontent.com/a/b/HEAD/r"))
            .revocation_url
            .is_some());
    }

    #[test]
    fn expired_saved_license_reports_error() {
        let kp = SigningKeyPair::generate();
        let dir = std::env::temp_dir().join(format!("cc-activation-exp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let a = Activation::new(cfg(&kp));
        a.load(&dir);
        let tok = license(&kp, "prod-cc", Some(now() + Duration::days(1)));
        a.save(Some(&tok)).unwrap();
        let later = now() + Duration::days(2);
        let st = a.status(later);
        assert!(!st.active);
        assert!(st.error.unwrap().contains("expiré"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
