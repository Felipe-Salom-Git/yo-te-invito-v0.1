#!/usr/bin/env bash
# M8: arranca la API compilada contra una base de pruebas M8 (por defecto yti_m8_test_upgrade).
# Uso: [M8_MAIL=1] start-api.sh <logfile> [db]   (M8_MAIL=1 superpone docker/m8/m8-mail.env: correo SOLO hacia Mailpit local)
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOG="$1"; DB="${2:-yti_m8_test_upgrade}"
set -a; . "$ROOT/docker/m8/m8.env"; set +a
export DATABASE_URL="postgresql://yti_m8_test:m8-test-only-not-a-secret@127.0.0.1:55432/${DB}?schema=public"
if [ "${M8_MAIL:-0}" = "1" ]; then set -a; . "$ROOT/docker/m8/m8-mail.env"; set +a; fi
bash "$ROOT/docker/m8/m8-guard.sh"
cd "$ROOT/apps/api"
exec node dist/main.js > "$LOG" 2>&1
