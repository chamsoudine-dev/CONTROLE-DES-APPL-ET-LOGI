//! Empreinte de la partie native (Rust) de l'application.
//!
//! Une interface publiée « à chaud » (voir `frontend_ota.rs`) n'est appliquée que si elle a été
//! construite à partir du MÊME code natif que le binaire installé : commandes, droits et cœur.
//! Toute modification côté Rust exige donc une vraie mise à jour de l'application.
//!
//! Ce fichier est partagé avec `build.rs` (`#[path]`) ; l'algorithme est dupliqué à l'identique
//! dans `scripts/native-fingerprint.mjs` (utilisé par la CI) : les deux doivent produire la même
//! empreinte, ce que vérifie le vecteur de test commun (`TEST_VECTOR`).
//!
//! Algorithme : fichiers listés ci-dessous (dossiers parcourus récursivement), chemins relatifs à
//! la racine du dépôt avec des `/`, triés par octets ; SHA-256 de la concaténation
//! `chemin 0x00 contenu-sans-\r 0x00` ; résultat en hexadécimal minuscule.
#![allow(dead_code)]

use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// Fichiers et dossiers qui définissent le contrat entre le binaire et l'interface.
pub const FINGERPRINT_PATHS: &[&str] = &[
    "Cargo.toml",
    "app/src-tauri/Cargo.toml",
    "app/src-tauri/build.rs",
    "app/src-tauri/commands.txt",
    "app/src-tauri/capabilities",
    "app/src-tauri/src",
    "crates/core/Cargo.toml",
    "crates/core/src",
    "crates/connectors/Cargo.toml",
    "crates/connectors/src",
    "crates/license/Cargo.toml",
    "crates/license/src",
];

/// Vecteur de test partagé avec `scripts/native-fingerprint.mjs --self-test`.
pub const TEST_VECTOR: (&[(&str, &[u8])], &str) = (
    &[("b/x.rs", b"fn b() {}\r\n"), ("a.toml", b"[a]\nk = 1\n")],
    "4e967c7b6d77a11a460573591e7c47b3e9b183c12890c756ae677ce31fc3c760",
);

/// Empreinte d'une liste `(chemin relatif, contenu)`.
pub fn fingerprint_of(files: &[(String, Vec<u8>)]) -> String {
    let mut sorted: Vec<&(String, Vec<u8>)> = files.iter().collect();
    sorted.sort_by(|a, b| a.0.as_bytes().cmp(b.0.as_bytes()));
    let mut h = Sha256::new();
    for (path, content) in sorted {
        h.update(path.as_bytes());
        h.update([0u8]);
        let cleaned: Vec<u8> = content.iter().copied().filter(|b| *b != b'\r').collect();
        h.update(&cleaned);
        h.update([0u8]);
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn collect(root: &Path, rel: &str, out: &mut Vec<(String, Vec<u8>)>) -> std::io::Result<()> {
    let full: PathBuf = root.join(rel);
    let meta = std::fs::metadata(&full)?;
    if meta.is_dir() {
        for entry in std::fs::read_dir(&full)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            collect(root, &format!("{rel}/{name}"), out)?;
        }
    } else if meta.is_file() {
        out.push((rel.to_owned(), std::fs::read(&full)?));
    }
    Ok(())
}

/// Empreinte du code natif à partir de la racine du dépôt.
pub fn native_fingerprint(repo_root: &Path) -> std::io::Result<String> {
    let mut files = Vec::new();
    for p in FINGERPRINT_PATHS {
        collect(repo_root, p, &mut files)?;
    }
    Ok(fingerprint_of(&files))
}
