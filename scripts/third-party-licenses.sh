#!/usr/bin/env bash
# Régénère THIRD_PARTY_LICENSES.md : licences des bibliothèques embarquées dans Control Center.
# Prérequis : cargo install cargo-about --locked --features cli ; npm ci dans app/.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
{
  echo "# Licences des composants tiers"
  echo
  echo "Control Center utilise les bibliothèques libres ci-dessous. Leurs licences sont reproduites"
  echo "intégralement, comme elles l'exigent. Généré par scripts/third-party-licenses.sh."
  echo
  cargo about generate --manifest-path app/src-tauri/Cargo.toml scripts/licenses/about.hbs
  echo
  node scripts/licenses/npm-licenses.mjs app
} > THIRD_PARTY_LICENSES.md
echo "THIRD_PARTY_LICENSES.md : $(wc -l < THIRD_PARTY_LICENSES.md) lignes"
