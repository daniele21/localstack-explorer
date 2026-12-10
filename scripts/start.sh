#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v pnpm >/dev/null; then echo "Install Node.js 22.12+ and pnpm first." >&2; exit 1; fi
if [ -z "${EXPLORER_PSQL:-}" ] && ! command -v psql >/dev/null && command -v brew >/dev/null; then
  candidate="$(brew --prefix libpq 2>/dev/null)/bin/psql"
  if [ -x "$candidate" ]; then export EXPLORER_PSQL="$candidate"; export PATH="$(dirname "$candidate"):$PATH"; fi
fi
pnpm install --frozen-lockfile
pnpm build
exec pnpm start
