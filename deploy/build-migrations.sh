#!/usr/bin/env bash
# Builds prisma/migrations from schema.prisma + prisma/sql/*.sql (in order) without
# the interactive `migrate dev`. Idempotent: existing migration folders are kept.
set -euo pipefail
cd "$(dirname "$0")/.."
M=prisma/migrations
mkdir -p "$M"
[ -f "$M/migration_lock.toml" ] || printf 'provider = "postgresql"\n' > "$M/migration_lock.toml"

if [ ! -d "$M/20261001000000_init" ]; then
  mkdir -p "$M/20261001000000_init"
  npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > "$M/20261001000000_init/migration.sql"
fi

for f in prisma/sql/*.sql; do
  name="$(basename "$f" .sql)"            # 08_finance_ops
  dir="$M/202610010000${name%%_*}_${name#*_}"   # 20261001000008_finance_ops
  if [ ! -d "$dir" ]; then mkdir -p "$dir" && cp "$f" "$dir/migration.sql"; fi
done
ls -1 "$M"
