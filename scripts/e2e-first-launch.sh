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
set -u
"$BIN" >"$APPLOG" 2>&1 &
PID=$!
alive() { kill -0 "$PID" 2>/dev/null; }
# Attend que la fenêtre soit réellement affichée (jusqu'à 60 s) au lieu d'un délai fixe :
# sur un runner chargé, l'app de debug peut mettre plus de 10 s à s'ouvrir.
WIN=""
for _ in $(seq 1 60); do
  alive || { echo "ÉCHEC : l'application s'est arrêtée au démarrage"; exit 2; }
  WIN=$(xdotool search --onlyvisible --name "^Control Center$" 2>/dev/null | head -n1 || true)
  [ -n "$WIN" ] && break
  sleep 1
done
[ -n "$WIN" ] || { echo "ÉCHEC : aucune fenêtre « Control Center » visible après 60 s"; import -window root "$SHOT" || true; exit 3; }
echo "fenêtre $WIN visible"
sleep 5 # chargement de l'interface
import -window root "$START" || true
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
alive || echo "ATTENTION : l'application s'est arrêtée pendant le test"
kill "$PID" 2>/dev/null || true
INNER
# WebKitGTK sous Xvfb (sans GPU) : sans ces variables la fenêtre reste vide.
export WEBKIT_DISABLE_DMABUF_RENDERER=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1
BIN="$ROOT/target/debug/control-center" SHOT="$HOME_DIR/after-setup.png" START="$HOME_DIR/start.png" APPLOG="$ROOT/e2e-app.log" \
  HOME="$HOME_DIR" XDG_DATA_HOME="$HOME_DIR/data" \
  timeout 150 xvfb-run -a -s "-screen 0 1280x820x24" bash "$HOME_DIR/run.sh" 2>&1 | tee "$ROOT/e2e-run.log" || true
cp "$HOME_DIR/after-setup.png" "$ROOT/e2e-after-setup.png" 2>/dev/null || true
cp "$HOME_DIR/start.png" "$ROOT/e2e-start.png" 2>/dev/null || true
fail() {
  echo "ÉCHEC : $1"
  echo "--- journal de l'application ---"; cat "$ROOT/e2e-app.log" 2>/dev/null || true
  exit 1
}
DB="$HOME_DIR/data/dev.chamsoudine.controlcenter/control-center.db"
test -f "$HOME_DIR/data/dev.chamsoudine.controlcenter/vault.json" || fail "vault.json absent"
test -f "$DB" || fail "base absente"
python3 - "$DB" <<'PY'
import sys
d = open(sys.argv[1], "rb").read()
assert not d.startswith(b"SQLite format 3"), "base non chiffrée"
for needle in (b"E2E User", b"CREATE TABLE", b"correct horse"):
    assert needle not in d, needle
print("OK : coffre créé, base chiffrée, aucun texte en clair")
PY
