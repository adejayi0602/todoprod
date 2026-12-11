#!/usr/bin/env bash
# Logs Docker in to GitHub Container Registry (ghcr.io).
# The token is never stored in this file: it comes from the CR_PAT environment
# variable if set, otherwise you are asked to paste it (input is hidden).
#
# Usage: ./gclog.sh

set -euo pipefail

GH_USER="adejayi0602"
REGISTRY="ghcr.io"

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: docker not found. Is Docker Desktop running and on your PATH?" >&2
  exit 1
fi

if [[ -z "${CR_PAT:-}" ]]; then
  read -r -s -p "Paste your GitHub token (input hidden): " CR_PAT
  echo
fi

if [[ -z "$CR_PAT" ]]; then
  echo "Error: no token given." >&2
  exit 1
fi

printf '%s' "$CR_PAT" | docker login "$REGISTRY" -u "$GH_USER" --password-stdin
unset CR_PAT
