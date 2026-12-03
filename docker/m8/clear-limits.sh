#!/usr/bin/env bash
# M8: borra SOLO las claves de limitadores/cuotas de yti-m8-redis (conserva las colas BullMQ `bull:*`).
set -e
[ "$(docker inspect -f '{{.Config.Labels}}' yti-m8-redis | grep -c 'yti-m8')" = "1" ] || { echo "no es yti-m8-redis"; exit 1; }
R() { docker exec -i yti-m8-redis redis-cli -a m8-test-only-not-a-secret --no-auth-warning "$@"; }
n=0; for k in $(R --scan --count 1000 | grep -v '^bull:'); do R del "$k" >/dev/null; n=$((n+1)); done; echo "claves de limitadores borradas: $n"
