#!/usr/bin/env bash
# Elimina SOLO los recursos nombrados de M8 (contenedores, red y volúmenes yti-m8-*). Nunca prune global.
set -e
docker compose -f "$(dirname "$0")/docker-compose.m8.yml" -p yti-m8 down -v
