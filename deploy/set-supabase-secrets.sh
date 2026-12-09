#!/usr/bin/env bash
# Prompts (hidden input) for the Supabase secrets, checks each one against
# Supabase, and only then writes them into .env. Wrong input is asked again.
# Usage: bash deploy/set-supabase-secrets.sh [project-ref] [pooler-host]
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
REF="${1:-noylpjrqlskhybngjqje}"
HOST="${2:-aws-0-ap-southeast-1.pooler.supabase.com}"
HOST="${HOST%%[~ ]*}" # tolerate a stray "~" or space typed after the host
cd "$APP_DIR"

current() { grep -E "^$1=" "$ENV_FILE" | cut -d= -f2- || true; }
enc() { node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$1"; }
dec() { node -e 'process.stdout.write(decodeURIComponent(process.argv[1]))' "$1"; }

db_ok() {
  DIRECT_URL="postgresql://postgres.$REF:$(enc "$1")@$HOST:5432/postgres" node -e '
    const { Client } = require("pg");
    const c = new Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
    c.connect().then(() => c.end()).catch((e) => { console.error("  -> " + e.message); process.exit(1); });
  '
}
# HTTP status of a Supabase Auth call made with the given key.
status() { curl -s -o /dev/null -w '%{http_code}' -H "apikey: $2" -H "Authorization: Bearer $2" "https://$REF.supabase.co/auth/v1/$1"; }

# 1) Database password (Enter keeps the one already in .env if it still works).
OLD_PW="$(current DIRECT_URL | sed -nE 's|^[^:]+://[^:]+:([^@]*)@.*|\1|p')"
[ -n "$OLD_PW" ] && OLD_PW="$(dec "$OLD_PW")"
while true; do
  read -rsp "Database password (Enter = keep current): " DB_PASSWORD; echo
  [ -z "$DB_PASSWORD" ] && DB_PASSWORD="$OLD_PW"
  if [ -n "$DB_PASSWORD" ] && db_ok "$DB_PASSWORD"; then echo "  Database password OK"; break; fi
  echo "  Database login failed. Paste the database password again."
done

# 2) Publishable (anon) key: sb_publishable_... or a legacy eyJ... JWT.
while true; do
  read -rsp "Publishable key (sb_publishable_...): " ANON_KEY; echo
  ANON_KEY="$(printf '%s' "$ANON_KEY" | tr -d '[:space:]')"
  case "$ANON_KEY" in sb_publishable_*|eyJ*) ;; *) echo "  That is not a publishable key (got ${#ANON_KEY} chars). Copy it again from API Keys."; continue;; esac
  if [ "$(status settings "$ANON_KEY")" = "200" ]; then echo "  Publishable key OK"; break; fi
  echo "  Supabase rejected this key. Copy it again."
done

# 3) Secret (service_role) key: sb_secret_... or a legacy eyJ... JWT.
while true; do
  read -rsp "Secret key (sb_secret_...): " SERVICE_KEY; echo
  SERVICE_KEY="$(printf '%s' "$SERVICE_KEY" | tr -d '[:space:]')"
  case "$SERVICE_KEY" in sb_secret_*|eyJ*) ;; *) echo "  That is not a secret key (got ${#SERVICE_KEY} chars). Click Reveal, then copy it again."; continue;; esac
  if [ "$SERVICE_KEY" = "$ANON_KEY" ]; then echo "  That is the publishable key. Paste the secret key."; continue; fi
  if [ "$(status 'admin/users?per_page=1' "$SERVICE_KEY")" = "200" ]; then echo "  Secret key OK"; break; fi
  echo "  Supabase rejected this key (it needs admin access). Copy it again."
done

# Replace (or append) KEY=VALUE. VALUE goes through ENVIRON so awk doesn't
# interpret backslashes or & in secrets.
setv() {
  local tmp
  tmp="$(mktemp)"
  KEY="$1" VALUE="$2" awk '
    BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VALUE"] }
    index($0, k "=") == 1 { print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$ENV_FILE" > "$tmp"
  cat "$tmp" > "$ENV_FILE" && rm -f "$tmp"
}

PW_ENC="$(enc "$DB_PASSWORD")"
setv NEXT_PUBLIC_SUPABASE_URL "https://$REF.supabase.co"
setv DATABASE_URL "postgresql://postgres.$REF:$PW_ENC@$HOST:6543/postgres?pgbouncer=true"
setv DIRECT_URL "postgresql://postgres.$REF:$PW_ENC@$HOST:5432/postgres"
setv NEXT_PUBLIC_SUPABASE_ANON_KEY "$ANON_KEY"
setv SUPABASE_SERVICE_ROLE_KEY "$SERVICE_KEY"
chmod 600 "$ENV_FILE"
echo "All three checked and saved to .env. Done."
