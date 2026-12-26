#!/usr/bin/env bash
# Builds both images, pushes them to GHCR tagged with the commit and `latest`, then asks Dokploy to redeploy
# if DOKPLOY_URL, DOKPLOY_API_KEY and DOKPLOY_COMPOSE_ID are set. Run from the repo root on a clean tree.
# Needs `gh auth refresh -s write:packages` once, and about 25 GB of free space in Docker.
#   PLATFORM=linux/arm64 scripts/release.sh   # for an ARM server
set -euo pipefail
owner=champ3oy platform=${PLATFORM:-linux/amd64}
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first: the image tag must match a commit." >&2; exit 1; }
tag=$(git rev-parse --short HEAD)
gh auth token | docker login ghcr.io -u "$owner" --password-stdin >/dev/null
docker buildx inspect breadboard >/dev/null 2>&1 || docker buildx create --name breadboard --driver docker-container >/dev/null
for name in builder app; do
  image="ghcr.io/$owner/breadboard-$name"
  echo "Building $image:$tag for $platform"
  docker buildx build --builder breadboard --platform "$platform" -f deploy/Dockerfile --target "$name" -t "$image:$tag" -t "$image:latest" --push .
done
if [ -n "${DOKPLOY_URL:-}" ] && [ -n "${DOKPLOY_API_KEY:-}" ] && [ -n "${DOKPLOY_COMPOSE_ID:-}" ]; then
  curl -fsS -X POST "$DOKPLOY_URL/api/compose.deploy" -H "x-api-key: $DOKPLOY_API_KEY" -H 'Content-Type: application/json' -d "{\"composeId\":\"$DOKPLOY_COMPOSE_ID\"}" >/dev/null
  echo "Asked Dokploy to redeploy."
else echo "Now redeploy breadboard in Dokploy."; fi
