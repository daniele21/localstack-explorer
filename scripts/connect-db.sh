#!/usr/bin/env bash
# Explicit one-tenant connection via an already-open local database port.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v psql >/dev/null; then
  if command -v brew >/dev/null && brew --prefix libpq >/dev/null 2>&1; then export PATH="$(brew --prefix libpq)/bin:$PATH"; fi
fi
if ! command -v psql >/dev/null; then echo "Install the PostgreSQL client (macOS: brew install libpq)." >&2; exit 1; fi
read -r -p "Tenant label: " EXPLORER_TENANT
read -r -p "Local PostgreSQL port [15432]: " port
port="${port:-15432}"
read -r -p "Database name [postgres]: " db
db="${db:-postgres}"
read -r -p "Database username: " user
read -r -s -p "Database password: " password
printf '\n'
read -r -p "SSL mode [require] (prefer for local dev): " ssl
ssl="${ssl:-require}"
export EXPLORER_TENANT
export EXPLORER_DATABASE_URL="$(DB_PORT="$port" DB_NAME="$db" DB_USER="$user" DB_PASSWORD="$password" DB_SSL="$ssl" node -e 'const e=process.env; const u=new URL("postgresql://127.0.0.1"); u.port=e.DB_PORT; u.username=e.DB_USER; u.password=e.DB_PASSWORD; u.pathname="/"+encodeURIComponent(e.DB_NAME); u.searchParams.set("sslmode",e.DB_SSL); process.stdout.write(u.href)')"
unset password
exec bash scripts/start.sh
