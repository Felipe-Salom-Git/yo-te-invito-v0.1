#!/usr/bin/env bash
# M8 guard: aborta (exit 1) si algún destino no es EXCLUSIVAMENTE el entorno local desechable de M8.
# Uso: set -a; . docker/m8/m8.env; set +a; bash docker/m8/m8-guard.sh   (no imprime credenciales)
fail() { echo "M8-GUARD FAIL: $1" >&2; exit 1; }
[[ "${DATABASE_URL:-}" =~ ^postgresql://[^@]+@127\.0\.0\.1:55432/(yti_m8_test_[a-z0-9_]+)(\?.*)?$ ]] \
  || fail "DATABASE_URL no apunta a 127.0.0.1:55432/yti_m8_test_*"
DBNAME="${BASH_REMATCH[1]}"
[[ "${REDIS_URL:-}" =~ ^redis://[^@]*@127\.0\.0\.1:56379$ ]] || fail "REDIS_URL no apunta a 127.0.0.1:56379"
[[ "${SMTP_HOST:-}" == "127.0.0.1" && ( "${SMTP_PORT:-}" == "51025" || "${SMTP_PORT:-}" == "51026" ) ]] || fail "SMTP no apunta a 127.0.0.1:51025"
for v in GETNET_CLIENT_ID GETNET_CLIENT_SECRET GOOGLE_CLIENT_ID GOOGLE_MAPS_API_KEY GOOGLE_GEOCODING_API_KEY GCS_PROJECT_ID GCS_SERVICE_ACCOUNT_KEY_FILE; do
  [[ -z "${!v:-}" ]] || fail "$v debe estar vacía en M8"
done
[[ "${MARKETING_EMAIL_SENDING_ENABLED:-}" =~ ^(false|true)$ ]] || fail "interruptor de envío indefinido"
# el contenedor de desarrollo (5433) y cualquier otro destino quedan fuera
echo "$DATABASE_URL $REDIS_URL" | grep -Eq '5433|:5432|:6379' && fail "destino de desarrollo/producción detectado"
docker inspect -f '{{.State.Health.Status}}' yti-m8-postgres yti-m8-redis yti-m8-mailpit 2>/dev/null | grep -vc healthy | grep -qx 0 \
  || fail "contenedores yti-m8-* no están sanos"
echo "M8-GUARD OK (db=${DBNAME}, redis=127.0.0.1:56379, smtp=127.0.0.1:51025, envío=${MARKETING_EMAIL_SENDING_ENABLED})"
