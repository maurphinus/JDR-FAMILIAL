#!/usr/bin/env bash
# Banc local vocal : aucun changement dans le Python principal ni dans AvatarFactory.
set -euo pipefail
cd "$(dirname "$0")/.."
VENV="${HOME}/.local/share/jdr-table/venv"
if [[ ! -x "$VENV/bin/python" ]]; then
    echo "Création de l'environnement vocal isolé…"
    python3 -m venv "$VENV"
fi
PY="$VENV/bin/python"
if ! "$PY" -c 'import faster_whisper' >/dev/null 2>&1; then
    echo "Installation unique des dépendances de transcription…"
    "$PY" -m pip install -r table/requirements-voice.txt
fi
exec "$PY" table/server.py --demo --host 0.0.0.0 --port 8766 --voice "$@"
