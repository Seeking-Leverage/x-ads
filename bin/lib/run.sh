#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
if [[ ! -d "$ROOT/node_modules" ]]; then
  echo "Run npm install in $ROOT first." >&2
  exit 1
fi
exec node --import tsx "$ROOT/src/cli.ts" "$@"
