#!/usr/bin/env bash
# Test de bout en bout du premier lancement (Linux, Xvfb + xdotool) :
# lance l'application réelle, remplit l'étape « Profil », vérifie que le coffre est créé
# et que la base est chiffrée (ni en-tête SQLite ni texte en clair).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
(cd app && npm run build >/dev/null)
cargo build -p control-center --features tauri/custom-protocol >/dev/null
HOME_DIR=$(mktemp -d)
cat > "$HOME_DIR/run.sh" <<'INNER'
"$BIN" >"$APPLOG" 2>&1 &
sleep 10
# Saisie au clavier (indépendante de la mise en page) : un clic dans le panneau de gauche,
# sans aucun champ, donne le focus à la fenêtre ; Tab atteint alors le premier champ du formulaire
# (Nom affiché), puis Phrase secrète, puis Confirmer ; Entrée valide le formulaire.
typ() { xdotool type --delay 90 "$1"; sleep 1; }
xdotool mousemove 120 760 click 1; sleep 1.5
xdotool key Tab; sleep 0.5; typ "E2E User"
xdotool key Tab; sleep 0.5; typ "correct horse battery staple"
xdotool key Tab; sleep 0.5; typ "correct horse battery staple"
xdotool key Return
sleep 10
import -window root "$SHOT" || true
kill %1
INNER
# WebKitGTK sous Xvfb (sans GPU) : sans ces variables la fenêtre reste vide.
export WEBKIT_DISABLE_DMABUF_RENDERER=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1
BIN="$ROOT/target/debug/control-center" SHOT="$HOME_DIR/after-setup.png" APPLOG="$ROOT/e2e-app.log" HOME="$HOME_DIR" \
  XDG_DATA_HOME="$HOME_DIR/data" timeout 90 xvfb-run -a -s "-screen 0 1280x820x24" bash "$HOME_DIR/run.sh" >/dev/null 2>&1 || true
cp "$HOME_DIR/after-setup.png" "$ROOT/e2e-after-setup.png" 2>/dev/null || true
DB="$HOME_DIR/data/dev.chamsoudine.controlcenter/control-center.db"
test -f "$HOME_DIR/data/dev.chamsoudine.controlcenter/vault.json" || { echo "ÉCHEC : vault.json absent"; exit 1; }
test -f "$DB" || { echo "ÉCHEC : base absente"; exit 1; }
python3 - "$DB" <<'PY'
import sys
d = open(sys.argv[1], "rb").read()
assert not d.startswith(b"SQLite format 3"), "base non chiffrée"
for needle in (b"E2E User", b"CREATE TABLE", b"correct horse"):
    assert needle not in d, needle
print("OK : coffre créé, base chiffrée, aucun texte en clair")
PY
