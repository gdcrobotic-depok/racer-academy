#!/usr/bin/env bash
# Calls one /api/cron/<job> endpoint with the CRON_SECRET from .env.
# Replaces vercel.json crons on a single VM. Schedule (UTC) in deploy/crontab.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
JOB="$1"
SECRET="$(grep -E '^CRON_SECRET=' "$APP_DIR/.env" | cut -d= -f2- | tr -d '"')"
curl -fsS --max-time 300 -H "Authorization: Bearer $SECRET" "http://127.0.0.1:3000/api/cron/$JOB" \
  | sed "s/^/$(date -u +%FT%TZ) $JOB /" >> "$APP_DIR/logs/cron.log" 2>&1 \
  || echo "$(date -u +%FT%TZ) $JOB FAILED" >> "$APP_DIR/logs/cron.log"
echo >> "$APP_DIR/logs/cron.log"
