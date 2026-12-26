#!/usr/bin/env bash
# Starts the app and builder images together and tries what matters: signing up, running a sketch, and compiling for real boards.
#   BREADBOARD_VERSION=<tag> scripts/check-images.sh
set -euo pipefail
compose() { docker compose -p breadboard-check -f deploy/docker-compose.yml -f deploy/docker-compose.check.yml --env-file deploy/.env.example "$@"; }
done_() { code=$?; [ $code = 0 ] || compose logs --tail 60; compose down -v >/dev/null 2>&1; exit $code; }
trap done_ EXIT
compose up -d --wait --wait-timeout 120
if compose exec -T builder curl -s -m 5 -o /dev/null https://example.com; then echo "The builder can reach the internet" >&2; exit 1; fi
node scripts/check-images.mjs http://localhost:5181 ${BOARDS:-}
