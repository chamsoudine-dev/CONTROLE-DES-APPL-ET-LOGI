#[path = "src/fingerprint.rs"]
mod fingerprint;

/// Empreinte du code natif + commit de construction, embarqués pour les mises à jour de
/// l'interface (`src/frontend_ota.rs`).
fn ota_metadata() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let fp = fingerprint::native_fingerprint(&root).expect("empreinte du code natif");
    println!("cargo:rustc-env=CC_NATIVE_FINGERPRINT={fp}");
    for p in fingerprint::FINGERPRINT_PATHS {
        println!("cargo:rerun-if-changed=../../{p}");
    }
    // Date (Unix) et commit du code embarqué ; 0 / vide hors dépôt git (archive source).
    let git = std::process::Command::new("git")
        .args(["log", "-1", "--format=%ct %H"])
        .current_dir(&root)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .unwrap_or_default();
    let mut parts = git.split_whitespace();
    let build = parts
        .next()
        .and_then(|t| t.parse::<u64>().ok())
        .unwrap_or(0);
    let commit = parts.next().unwrap_or_default();
    println!("cargo:rustc-env=CC_EMBEDDED_BUILD={build}");
    println!("cargo:rustc-env=CC_EMBEDDED_COMMIT={commit}");
    println!("cargo:rerun-if-changed=../../.git/HEAD");
}

fn main() {
    ota_metadata();
    // Liste unique des commandes exposées : chacune exige une permission explicite
    // (capabilities/default.json), aucune commande n'est accessible par défaut.
    let list = std::fs::read_to_string("commands.txt").expect("commands.txt");
    let commands: Vec<&'static str> = list
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| &*Box::leak(l.to_owned().into_boxed_str()))
        .collect();
    let commands: &'static [&'static str] = Box::leak(commands.into_boxed_slice());
    println!("cargo:rerun-if-changed=commands.txt");
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("tauri build");
}
