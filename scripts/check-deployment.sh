#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
temp_dir=$(mktemp -d)
compose=(docker compose --project-name "whiteboard-check-$$" --env-file deploy/check.env -f compose.yaml -f deploy/compose.check.yaml)
cleanup() {
  "${compose[@]}" down --volumes
  rm -r "$temp_dir"
}
trap cleanup EXIT
"${compose[@]}" up -d --build --wait
"${compose[@]}" cp gateway:/data/caddy/pki/authorities/local/root.crt "$temp_dir/root.crt"
curl -fsS --retry 12 --retry-all-errors --retry-delay 1 --cacert "$temp_dir/root.crt" https://localhost:18443/healthz
export NODE_EXTRA_CA_CERTS="$temp_dir/root.crt"
node scripts/check-release.mjs exercise "$temp_dir/room.json"
"${compose[@]}" restart board
"${compose[@]}" up -d --no-deps --no-recreate --wait board
node scripts/check-release.mjs reopen "$temp_dir/room.json"
