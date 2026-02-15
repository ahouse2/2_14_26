#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
export COPYFILE_DISABLE=1

PYTHON_BIN="${PYTHON_BIN:-}"
if [[ -z "${PYTHON_BIN}" ]]; then
  if command -v python3.12 >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python3.12)"
  elif command -v python3.11 >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python3.11)"
  else
    echo "No supported Python found. Install Python 3.11 or 3.12 first."
    exit 1
  fi
fi

echo "Using Python interpreter: ${PYTHON_BIN}"
"${PYTHON_BIN}" --version

if [[ -d ".venv" ]]; then
  echo "Removing existing .venv"
  rm -rf .venv
fi

"${PYTHON_BIN}" -m venv .venv
source .venv/bin/activate
find .venv -name '._*' -type f -delete || true

python -m pip install --upgrade pip setuptools wheel
find .venv -name '._*' -type f -delete || true
python -m pip install --no-input --no-cache-dir --prefer-binary -r backend/requirements.txt
find .venv -name '._*' -type f -delete || true

echo
echo "Python environment ready."
echo "Activate with: source .venv/bin/activate"
echo "Verify with: python --version && python -m pip --version"
