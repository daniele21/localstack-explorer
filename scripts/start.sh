#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v pnpm >/dev/null; then echo "Install Node.js 22.12+ and pnpm first." >&2; exit 1; fi
pnpm install --frozen-lockfile
pnpm build
exec pnpm start
