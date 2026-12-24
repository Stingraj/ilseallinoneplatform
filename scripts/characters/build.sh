#!/usr/bin/env bash
# Makes the 3D characters of the phone app: public/characters/*.glb. Only needed after changing one of the .py files here.
# Needs Python 3.11 or newer with: numpy scipy scikit-image fast-simplification
# Usage: scripts/characters/build.sh [python] [folder]
set -euo pipefail
cd "$(dirname "$0")"
PYTHON="${1:-python3}"; OUT="$(realpath "${2:-../../public/characters}")"
pids=(); for who in dolphin baby butterfly; do "$PYTHON" "$who.py" "$OUT" & pids+=($!); done
for pid in "${pids[@]}"; do wait "$pid"; done
