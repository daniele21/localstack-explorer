#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v pnpm >/dev/null; then echo "Install Node.js 22.12+ and pnpm first." >&2; exit 1; fi
if [[ -f pnpm-lock.yaml ]]; then pnpm install --frozen-lockfile; else pnpm install --no-frozen-lockfile; fi
pnpm build
exec pnpm start
