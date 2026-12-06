#!/usr/bin/env node
// Empreinte du code natif (Rust) — copie conforme de app/src-tauri/src/fingerprint.rs.
// Utilisée par la CI pour marquer chaque interface publiée « à chaud » : l'application n'installe
// une interface que si cette empreinte est identique à celle de son propre binaire.
//
//   node scripts/native-fingerprint.mjs              → affiche l'empreinte du dépôt
//   node scripts/native-fingerprint.mjs --self-test  → vérifie le vecteur commun avec Rust
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FINGERPRINT_PATHS = [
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

const TEST_VECTOR = {
  files: [
    ["b/x.rs", Buffer.from("fn b() {}\r\n")],
    ["a.toml", Buffer.from("[a]\nk = 1\n")],
  ],
  expected: "4e967c7b6d77a11a460573591e7c47b3e9b183c12890c756ae677ce31fc3c760",
};

export function fingerprintOf(files) {
  const sorted = [...files].sort((a, b) => Buffer.compare(Buffer.from(a[0]), Buffer.from(b[0])));
  const h = createHash("sha256");
  for (const [path, content] of sorted) {
    h.update(Buffer.from(path));
    h.update(Buffer.from([0]));
    h.update(Buffer.from(content.filter((b) => b !== 0x0d)));
    h.update(Buffer.from([0]));
  }
  return h.digest("hex");
}

function collect(root, rel, out) {
  const full = join(root, rel);
  const st = statSync(full);
  if (st.isDirectory()) {
    for (const name of readdirSync(full)) collect(root, `${rel}/${name}`, out);
  } else if (st.isFile()) {
    out.push([rel, readFileSync(full)]);
  }
}

export function nativeFingerprint(root) {
  const files = [];
  for (const p of FINGERPRINT_PATHS) collect(root, p, files);
  return fingerprintOf(files);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--self-test")) {
    const got = fingerprintOf(TEST_VECTOR.files);
    if (got !== TEST_VECTOR.expected) {
      console.error(`Vecteur de test : attendu ${TEST_VECTOR.expected}, obtenu ${got}`);
      process.exit(1);
    }
    console.log("ok");
  } else {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    console.log(nativeFingerprint(root));
  }
}
