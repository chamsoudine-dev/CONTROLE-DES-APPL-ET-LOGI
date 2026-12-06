//! Mises à jour « à chaud » de l'interface (front-end) depuis GitHub.
//!
//! À chaque modification de l'interface poussée sur `main`, la CI (`frontend-ota.yml`) construit
//! l'interface, l'archive (`tar.gz`), la signe avec la clé minisign des mises à jour et la publie
//! dans la release GitHub `frontend-latest` avec un manifeste `frontend.json`.
//!
//! L'application télécharge cette archive, vérifie la signature avec la clé publique embarquée
//! (`plugins.updater.pubkey`), vérifie que l'interface a été construite pour le même code natif
//! (empreinte, voir `fingerprint.rs`), puis la sert à la place de l'interface intégrée : un simple
//! rechargement de la fenêtre suffit, sans réinstaller l'application. L'origine de la page ne
//! change pas (`tauri://localhost`) : droits, CSP et données locales restent identiques.
//!
//! Garde-fous :
//! - archive non signée, signature invalide ou clé absente → refus ;
//! - interface construite pour un autre code natif → refus (une mise à jour complète est requise) ;
//! - anti-retour en arrière : numéro de build strictement croissant ;
//! - démarrage surveillé : si l'interface installée ne confirme pas son démarrage
//!   (`frontend_boot_ok`), le lancement suivant revient automatiquement à l'interface intégrée ;
//! - archive bornée (taille, nombre de fichiers), chemins normalisés (pas de `..`).
use crate::state::CmdResult;
use cc_core::CoreError;
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};
use tauri::{Manager, Runtime};

/// Manifeste de la dernière interface publiée par la CI.
pub const MANIFEST_URL: &str = "https://github.com/chamsoudine-dev/CONTROLE-DES-APPL-ET-LOGI/releases/download/frontend-latest/frontend.json";
/// Hôtes autorisés pour le manifeste, l'archive et leurs redirections.
const ALLOWED_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];
/// Manifeste interne, inclus dans l'archive signée : c'est lui qui fait foi.
const INNER_MANIFEST: &str = "cc-frontend.json";
const MAX_ARCHIVE: usize = 30 * 1024 * 1024;
const MAX_UNPACKED: usize = 80 * 1024 * 1024;
const MAX_FILES: usize = 5000;

const ARCHIVE_FILE: &str = "bundle.tar.gz";
const SIG_FILE: &str = "bundle.tar.gz.sig";
const STATE_FILE: &str = "state.json";

/// Empreinte du code natif de ce binaire (calculée par `build.rs`).
pub const NATIVE_FINGERPRINT: &str = env!("CC_NATIVE_FINGERPRINT");
const EMBEDDED_BUILD: &str = env!("CC_EMBEDDED_BUILD");
const EMBEDDED_COMMIT: &str = env!("CC_EMBEDDED_COMMIT");

fn embedded_build() -> u64 {
    EMBEDDED_BUILD.parse().unwrap_or(0)
}

/// Description d'une interface publiée.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct BundleInfo {
    /// Date Unix du commit : sert de numéro de build (strictement croissant).
    pub build: u64,
    /// Version de l'application au moment de la construction.
    pub version: String,
    pub commit: String,
    pub native_fingerprint: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Deserialize)]
struct RemoteManifest {
    #[serde(flatten)]
    info: BundleInfo,
    url: String,
    /// Signature minisign de l'archive (fichier `.sig` produit par `tauri signer sign`).
    signature: String,
}

struct Bundle {
    info: BundleInfo,
    files: HashMap<String, Vec<u8>>,
}

#[derive(Default, Serialize, Deserialize)]
struct OtaState {
    /// Build de l'interface installée.
    #[serde(default)]
    active_build: Option<u64>,
    /// Vrai entre le chargement d'une interface installée et la confirmation de son démarrage.
    #[serde(default)]
    pending_boot: bool,
    /// Builds écartés après un échec de démarrage : jamais réinstallés automatiquement.
    #[serde(default)]
    bad_builds: Vec<u64>,
}

/// État partagé entre le fournisseur d'assets et les commandes.
#[derive(Default)]
pub struct Shared {
    dir: OnceLock<PathBuf>,
    pubkey: OnceLock<String>,
    active: RwLock<Option<Arc<Bundle>>>,
    /// Build écarté au démarrage (échec de la précédente ouverture), pour l'afficher.
    rolled_back: Mutex<Option<u64>>,
    /// Sérialise installations / réinitialisations.
    io: Mutex<()>,
}

/// Fournisseur d'assets : interface installée si présente, sinon interface intégrée.
pub struct OtaAssets<R: Runtime> {
    embedded: Box<dyn tauri::Assets<R>>,
    shared: Arc<Shared>,
}

impl<R: Runtime> tauri::Assets<R> for OtaAssets<R> {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        if let Some(bundle) = self.shared.active.read().as_ref() {
            // Jamais de mélange avec l'interface intégrée : un fichier absent reste absent.
            let path = key.as_ref().trim_start_matches('/');
            return bundle.files.get(path).map(|b| Cow::Owned(b.clone()));
        }
        self.embedded.get(key)
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.embedded.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        // La CSP de la configuration reste appliquée telle quelle ; Vite ne produit aucun script
        // en ligne, donc aucune empreinte supplémentaire n'est nécessaire.
        self.embedded.csp_hashes(html_path)
    }
}

/// Remplace les assets du contexte par le fournisseur OTA et renvoie l'état partagé.
pub fn install_assets<R: Runtime>(ctx: &mut tauri::Context<R>) -> Arc<Shared> {
    struct Empty;
    impl<R: Runtime> tauri::Assets<R> for Empty {
        fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> {
            None
        }
        fn iter(&self) -> Box<AssetsIter<'_>> {
            Box::new(std::iter::empty())
        }
        fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
            Box::new(std::iter::empty())
        }
    }
    let shared = Arc::new(Shared::default());
    let embedded = ctx.set_assets(Box::new(Empty));
    ctx.set_assets(Box::new(OtaAssets {
        embedded,
        shared: shared.clone(),
    }));
    shared
}

/// État géré par Tauri pour les commandes.
pub struct OtaHandle(pub Arc<Shared>);

fn err(msg: impl Into<String>) -> CoreError {
    CoreError::External(msg.into())
}

fn read_state(dir: &Path) -> OtaState {
    std::fs::read(dir.join(STATE_FILE))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn write_state(dir: &Path, s: &OtaState) -> std::io::Result<()> {
    write_atomic(
        dir,
        STATE_FILE,
        &serde_json::to_vec_pretty(s).unwrap_or_default(),
    )
}

fn write_atomic(dir: &Path, name: &str, data: &[u8]) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join(format!("{name}.tmp"));
    std::fs::write(&tmp, data)?;
    std::fs::rename(tmp, dir.join(name))
}

fn remove_bundle_files(dir: &Path) {
    let _ = std::fs::remove_file(dir.join(ARCHIVE_FILE));
    let _ = std::fs::remove_file(dir.join(SIG_FILE));
}

/// Vérifie la signature minisign (clé et signature encodées en base64, format Tauri).
pub fn verify_signature(data: &[u8], signature_b64: &str, pubkey_b64: &str) -> CmdResult<()> {
    use data_encoding::BASE64;
    use minisign_verify::{PublicKey, Signature};
    if pubkey_b64.trim().is_empty() {
        return Err(err(
            "clé publique de mise à jour absente : mises à jour refusées",
        ));
    }
    let decode = |s: &str| -> CmdResult<String> {
        let bytes = BASE64
            .decode(s.trim().as_bytes())
            .map_err(|_| err("encodage base64 invalide"))?;
        String::from_utf8(bytes).map_err(|_| err("encodage invalide"))
    };
    let pk = PublicKey::decode(&decode(pubkey_b64)?).map_err(|_| err("clé publique invalide"))?;
    let sig = Signature::decode(&decode(signature_b64)?).map_err(|_| err("signature illisible"))?;
    pk.verify(data, &sig, false)
        .map_err(|_| err("signature invalide : mise à jour de l'interface refusée"))
}

/// Normalise un chemin d'archive ; refuse les chemins absolus ou remontants.
fn clean_path(raw: &Path) -> Option<String> {
    use std::path::Component;
    let mut parts = Vec::new();
    for c in raw.components() {
        match c {
            Component::Normal(p) => parts.push(p.to_str()?.to_owned()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Décompresse l'archive en mémoire (bornée) et lit le manifeste interne.
fn unpack(archive: &[u8]) -> CmdResult<Bundle> {
    let gz = flate2::read::GzDecoder::new(archive);
    let mut tar = tar::Archive::new(gz);
    let mut files = HashMap::new();
    let mut total = 0usize;
    for entry in tar.entries().map_err(|_| err("archive illisible"))? {
        let mut entry = entry.map_err(|_| err("archive illisible"))?;
        let kind = entry.header().entry_type();
        if kind.is_dir() {
            continue;
        }
        if !kind.is_file() {
            return Err(err("archive refusée : lien ou fichier spécial"));
        }
        let path = entry.path().map_err(|_| err("chemin invalide"))?;
        let path = clean_path(&path).ok_or_else(|| err("archive refusée : chemin interdit"))?;
        let mut buf = Vec::new();
        entry
            .by_ref()
            .take((MAX_UNPACKED - total + 1) as u64)
            .read_to_end(&mut buf)
            .map_err(|_| err("archive illisible"))?;
        total += buf.len();
        if total > MAX_UNPACKED || files.len() >= MAX_FILES {
            return Err(err("archive refusée : trop volumineuse"));
        }
        files.insert(path, buf);
    }
    let info: BundleInfo = files
        .get(INNER_MANIFEST)
        .and_then(|b| serde_json::from_slice(b).ok())
        .ok_or_else(|| err("archive refusée : manifeste interne absent"))?;
    if !files.contains_key("index.html") {
        return Err(err("archive refusée : index.html absent"));
    }
    Ok(Bundle { info, files })
}

/// Raison pour laquelle une interface ne peut pas être appliquée à ce binaire, le cas échéant.
fn incompatibility(info: &BundleInfo, current: Option<u64>, bad: &[u64]) -> Option<String> {
    if info.native_fingerprint != NATIVE_FINGERPRINT {
        return Some(
            "cette interface nécessite une version plus récente de l'application : installez d'abord la mise à jour complète"
                .into(),
        );
    }
    if bad.contains(&info.build) {
        return Some("cette interface n'a pas réussi à démarrer précédemment : ignorée".into());
    }
    if info.build <= embedded_build() || current.is_some_and(|c| info.build <= c) {
        return Some("vous avez déjà la dernière interface".into());
    }
    None
}

/// À appeler dans `setup`, AVANT la création de la fenêtre : charge l'interface installée.
pub fn load_at_startup(shared: &Shared, dir: PathBuf, pubkey: String) {
    let _ = shared.pubkey.set(pubkey);
    let _ = shared.dir.set(dir.clone());
    if tauri::is_dev() {
        return; // en développement, l'interface vient du serveur Vite
    }
    load_installed(shared, &dir);
}

fn load_installed(shared: &Shared, dir: &Path) {
    let dir = dir.to_path_buf();
    let mut state = read_state(&dir);
    let Some(build) = state.active_build else {
        return;
    };
    if state.pending_boot {
        // L'ouverture précédente n'a jamais confirmé son démarrage : retour à l'interface intégrée.
        state.bad_builds.push(build);
        state.active_build = None;
        state.pending_boot = false;
        remove_bundle_files(&dir);
        let _ = write_state(&dir, &state);
        *shared.rolled_back.lock() = Some(build);
        return;
    }
    let loaded = (|| -> CmdResult<Bundle> {
        let archive = std::fs::read(dir.join(ARCHIVE_FILE)).map_err(|_| err("archive absente"))?;
        let sig =
            std::fs::read_to_string(dir.join(SIG_FILE)).map_err(|_| err("signature absente"))?;
        verify_signature(
            &archive,
            &sig,
            shared.pubkey.get().map_or("", String::as_str),
        )?;
        let bundle = unpack(&archive)?;
        if bundle.info.build != build || bundle.info.native_fingerprint != NATIVE_FINGERPRINT {
            return Err(err("interface obsolète"));
        }
        Ok(bundle)
    })();
    match loaded {
        Ok(bundle) if bundle.info.build > embedded_build() => {
            state.pending_boot = true;
            let _ = write_state(&dir, &state);
            *shared.active.write() = Some(Arc::new(bundle));
        }
        // Binaire mis à jour depuis (interface intégrée plus récente) ou fichiers altérés.
        _ => {
            state.active_build = None;
            remove_bundle_files(&dir);
            let _ = write_state(&dir, &state);
        }
    }
}

fn http_client() -> CmdResult<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(concat!("ControlCenter/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(120))
        .connect_timeout(Duration::from_secs(10))
        .https_only(true)
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                attempt.error("trop de redirections")
            } else if is_allowed_url(attempt.url().as_str()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|e| err(e.to_string()))
}

fn is_allowed_url(raw: &str) -> bool {
    url::Url::parse(raw).is_ok_and(|u| {
        u.scheme() == "https" && u.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h))
    })
}

async fn get_bytes(client: &reqwest::Client, url: &str, max: usize) -> CmdResult<Vec<u8>> {
    if !is_allowed_url(url) {
        return Err(err("adresse de téléchargement non autorisée"));
    }
    let mut resp = client.get(url).send().await.map_err(|e| {
        err(if e.is_timeout() {
            "délai dépassé"
        } else if e.is_connect() {
            "connexion impossible (hors ligne ?)"
        } else {
            "erreur réseau"
        })
    })?;
    match resp.status().as_u16() {
        200 => {}
        404 => return Err(err("aucune interface publiée sur GitHub pour l'instant")),
        s => return Err(err(format!("GitHub a répondu HTTP {s}"))),
    }
    let mut body = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|_| err("téléchargement interrompu"))?
    {
        body.extend_from_slice(&chunk);
        if body.len() > max {
            return Err(err("fichier trop volumineux"));
        }
    }
    Ok(body)
}

async fn fetch_manifest(client: &reqwest::Client) -> CmdResult<RemoteManifest> {
    let raw = get_bytes(client, MANIFEST_URL, 256 * 1024).await?;
    serde_json::from_slice(&raw).map_err(|_| err("manifeste de l'interface invalide"))
}

// ---------------------------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct FrontendStatus {
    /// Clé publique présente : les mises à jour de l'interface sont possibles.
    pub enabled: bool,
    pub dev: bool,
    /// Interface installée depuis GitHub (sinon : interface intégrée au binaire).
    pub active: Option<BundleInfo>,
    pub embedded_build: u64,
    pub embedded_commit: String,
    pub native_fingerprint: String,
    /// Build écarté au démarrage car l'ouverture précédente avait échoué.
    pub rolled_back: Option<u64>,
}

#[derive(Serialize)]
pub struct FrontendCheck {
    pub available: bool,
    pub remote: BundleInfo,
    /// Pourquoi l'interface publiée n'est pas applicable (si `available` est faux).
    pub reason: Option<String>,
}

fn shared(app: &tauri::AppHandle) -> Arc<Shared> {
    app.state::<OtaHandle>().0.clone()
}

#[tauri::command]
pub fn frontend_update_status(app: tauri::AppHandle) -> FrontendStatus {
    let s = shared(&app);
    let active = s.active.read().as_ref().map(|b| b.info.clone());
    FrontendStatus {
        enabled: s.pubkey.get().is_some_and(|k| !k.trim().is_empty()),
        dev: tauri::is_dev(),
        active,
        embedded_build: embedded_build(),
        embedded_commit: EMBEDDED_COMMIT.to_owned(),
        native_fingerprint: NATIVE_FINGERPRINT.to_owned(),
        rolled_back: rolled_back(&s),
    }
}

fn rolled_back(s: &Shared) -> Option<u64> {
    *s.rolled_back.lock()
}

#[tauri::command]
pub async fn frontend_update_check(app: tauri::AppHandle) -> CmdResult<FrontendCheck> {
    let s = shared(&app);
    let manifest = fetch_manifest(&http_client()?).await?;
    let current = s.active.read().as_ref().map(|b| b.info.build);
    let bad = s
        .dir
        .get()
        .map(|d| read_state(d).bad_builds)
        .unwrap_or_default();
    let reason = incompatibility(&manifest.info, current, &bad);
    Ok(FrontendCheck {
        available: reason.is_none(),
        remote: manifest.info,
        reason,
    })
}

/// Télécharge, vérifie et active la dernière interface. L'interface appelle ensuite
/// `location.reload()` pour l'afficher.
#[tauri::command]
pub async fn frontend_update_install(app: tauri::AppHandle) -> CmdResult<BundleInfo> {
    let s = shared(&app);
    if tauri::is_dev() {
        return Err(err("indisponible en mode développement"));
    }
    let pubkey = s.pubkey.get().cloned().unwrap_or_default();
    let dir = s
        .dir
        .get()
        .cloned()
        .ok_or_else(|| err("dossier de données introuvable"))?;
    let client = http_client()?;
    let manifest = fetch_manifest(&client).await?;
    let current = s.active.read().as_ref().map(|b| b.info.build);
    if let Some(reason) = incompatibility(&manifest.info, current, &read_state(&dir).bad_builds) {
        return Err(err(reason));
    }
    let archive = get_bytes(&client, &manifest.url, MAX_ARCHIVE).await?;
    verify_signature(&archive, &manifest.signature, &pubkey)?;
    let bundle = unpack(&archive)?;
    // Le manifeste interne (signé) fait foi : il doit correspondre à l'annonce.
    if bundle.info.build != manifest.info.build
        || bundle.info.commit != manifest.info.commit
        || bundle.info.native_fingerprint != manifest.info.native_fingerprint
    {
        return Err(err("manifeste incohérent : mise à jour refusée"));
    }

    let _io = s.io.lock();
    let io = |e: std::io::Error| err(format!("écriture impossible : {e}"));
    write_atomic(&dir, ARCHIVE_FILE, &archive).map_err(io)?;
    write_atomic(&dir, SIG_FILE, manifest.signature.as_bytes()).map_err(io)?;
    let mut state = read_state(&dir);
    state.active_build = Some(bundle.info.build);
    // Le rechargement qui suit doit confirmer le démarrage, sinon retour arrière au prochain lancement.
    state.pending_boot = true;
    write_state(&dir, &state).map_err(io)?;
    let info = bundle.info.clone();
    *s.active.write() = Some(Arc::new(bundle));
    *s.rolled_back.lock() = None;
    Ok(info)
}

/// Revient à l'interface intégrée au binaire (l'interface recharge ensuite la page).
#[tauri::command]
pub fn frontend_update_reset(app: tauri::AppHandle) -> CmdResult<()> {
    let s = shared(&app);
    let _io = s.io.lock();
    if let Some(dir) = s.dir.get() {
        let mut state = read_state(dir);
        if let Some(b) = state.active_build.take() {
            // Retour volontaire : ce build ne sera pas réinstallé automatiquement.
            if !state.bad_builds.contains(&b) {
                state.bad_builds.push(b);
            }
        }
        state.pending_boot = false;
        remove_bundle_files(dir);
        write_state(dir, &state).map_err(|e| err(e.to_string()))?;
    }
    *s.active.write() = None;
    Ok(())
}

/// Appelée par l'interface une fois affichée : confirme que l'interface installée fonctionne.
#[tauri::command]
pub fn frontend_boot_ok(app: tauri::AppHandle) {
    let s = shared(&app);
    let _io = s.io.lock();
    if let Some(dir) = s.dir.get() {
        let mut state = read_state(dir);
        if state.pending_boot {
            state.pending_boot = false;
            let _ = write_state(dir, &state);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tar_gz(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut b = tar::Builder::new(flate2::write::GzEncoder::new(
            Vec::new(),
            flate2::Compression::default(),
        ));
        for (path, data) in entries {
            let mut h = tar::Header::new_gnu();
            h.set_size(data.len() as u64);
            h.set_mode(0o644);
            h.set_entry_type(tar::EntryType::Regular);
            // `append_data` refuserait `..` : on écrit le nom brut pour tester le refus.
            h.as_gnu_mut().unwrap().name[..path.len()].copy_from_slice(path.as_bytes());
            h.set_cksum();
            b.append(&h, *data).unwrap();
        }
        b.into_inner().unwrap().finish().unwrap()
    }

    fn manifest(build: u64) -> Vec<u8> {
        serde_json::to_vec(&BundleInfo {
            build,
            version: "1.0.0".into(),
            commit: "abc".into(),
            native_fingerprint: NATIVE_FINGERPRINT.into(),
            date: String::new(),
            notes: String::new(),
        })
        .unwrap()
    }

    #[test]
    fn unpack_reads_manifest_and_files() {
        let m = manifest(42);
        let a = tar_gz(&[
            ("./index.html", b"<html></html>"),
            ("assets/app.js", b"x"),
            (INNER_MANIFEST, &m),
        ]);
        let b = unpack(&a).unwrap();
        assert_eq!(b.info.build, 42);
        assert_eq!(b.files["index.html"], b"<html></html>");
        assert!(b.files.contains_key("assets/app.js"));
    }

    #[test]
    fn unpack_rejects_traversal_and_missing_manifest() {
        let m = manifest(1);
        let evil = tar_gz(&[
            ("../evil.js", b"x"),
            ("index.html", b""),
            (INNER_MANIFEST, &m),
        ]);
        assert!(unpack(&evil).is_err());
        assert!(unpack(&tar_gz(&[("index.html", b"")])).is_err());
        assert!(unpack(&tar_gz(&[(INNER_MANIFEST, &m)])).is_err());
        assert!(unpack(b"pas une archive").is_err());
    }

    #[test]
    fn compatibility_rules() {
        let mut info: BundleInfo = serde_json::from_slice(&manifest(u64::MAX - 1)).unwrap();
        assert!(incompatibility(&info, None, &[]).is_none());
        assert!(
            incompatibility(&info, Some(u64::MAX - 1), &[]).is_some(),
            "même build"
        );
        assert!(
            incompatibility(&info, None, &[u64::MAX - 1]).is_some(),
            "build écarté"
        );
        info.native_fingerprint = "autre".into();
        assert!(
            incompatibility(&info, None, &[]).is_some(),
            "code natif différent"
        );
        info.native_fingerprint = NATIVE_FINGERPRINT.into();
        info.build = 0;
        assert!(
            incompatibility(&info, None, &[]).is_some(),
            "plus ancien que l'intégrée"
        );
    }

    #[test]
    fn signature_is_required_and_checked() {
        // Paire minisign de test (générée par `tauri signer generate`, sans mot de passe).
        let pubkey = include_str!("../tests/ota-test.pub").trim();
        let sig = include_str!("../tests/ota-test-data.bin.sig").trim();
        let data = include_bytes!("../tests/ota-test-data.bin");
        assert!(verify_signature(data, sig, pubkey).is_ok());
        assert!(verify_signature(b"autre contenu", sig, pubkey).is_err());
        assert!(
            verify_signature(data, sig, "").is_err(),
            "clé absente → refus"
        );
        assert!(verify_signature(data, "", pubkey).is_err());
    }

    #[test]
    fn only_github_hosts_over_https() {
        assert!(is_allowed_url(MANIFEST_URL));
        assert!(is_allowed_url(
            "https://objects.githubusercontent.com/github-production-release-asset/x"
        ));
        assert!(!is_allowed_url("http://github.com/x"));
        assert!(!is_allowed_url("https://evil.example/github.com"));
        assert!(!is_allowed_url("https://github.com.evil.example/x"));
    }

    #[test]
    fn startup_rolls_back_unconfirmed_boot() {
        let dir = std::env::temp_dir().join(format!("cc-ota-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state = OtaState {
            active_build: Some(7),
            pending_boot: true,
            bad_builds: vec![],
        };
        write_state(&dir, &state).unwrap();
        std::fs::write(dir.join(ARCHIVE_FILE), b"x").unwrap();
        let shared = Shared::default();
        load_installed(&shared, &dir);
        let state = read_state(&dir);
        assert_eq!(state.active_build, None);
        assert_eq!(state.bad_builds, vec![7]);
        assert!(!dir.join(ARCHIVE_FILE).exists());
        assert_eq!(*shared.rolled_back.lock(), Some(7));
        assert!(shared.active.read().is_none());

        // Fichiers altérés (signature absente) : l'interface intégrée est conservée.
        write_state(
            &dir,
            &OtaState {
                active_build: Some(8),
                ..OtaState::default()
            },
        )
        .unwrap();
        std::fs::write(dir.join(ARCHIVE_FILE), b"x").unwrap();
        load_installed(&shared, &dir);
        assert!(shared.active.read().is_none());
        assert_eq!(read_state(&dir).active_build, None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
