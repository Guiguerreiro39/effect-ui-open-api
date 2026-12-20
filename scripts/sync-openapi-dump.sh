#!/usr/bin/env bash
set -euo pipefail

API_DIR="${API_DIR:-../hono-open-api}"
OUTPUT_PATH="./openapi.json"
TMP_SPEC=""

cleanup() {
  if [ -n "$TMP_SPEC" ] && [ -f "$TMP_SPEC" ]; then
    rm -f "$TMP_SPEC"
  fi
}
trap cleanup EXIT

if [ ! -d "$API_DIR" ] || [ ! -f "$API_DIR/package.json" ]; then
  echo "Error: API_DIR '$API_DIR' does not exist or is missing package.json." >&2
  echo "Set API_DIR to your hono-open-api checkout (for example: API_DIR=../hono-open-api pnpm sync:openapi:dump)" >&2
  echo "or use 'pnpm sync:openapi' against a live backend server." >&2
  exit 1
fi

TMP_SPEC="$(mktemp "${OUTPUT_PATH}.XXXXXX")"

if ! pnpm --silent --dir "$API_DIR" run openapi:dump > "$TMP_SPEC"; then
  echo "Error: Failed to run 'pnpm --silent --dir \"$API_DIR\" run openapi:dump'." >&2
  echo "Confirm that '$API_DIR' defines an 'openapi:dump' script and its dependencies are installed." >&2
  exit 1
fi

if [ ! -s "$TMP_SPEC" ]; then
  echo "Error: Contract Dump from '$API_DIR' produced empty output; leaving '$OUTPUT_PATH' untouched." >&2
  exit 1
fi

if ! node -e '
const fs = require("node:fs");
const raw = fs.readFileSync(process.argv[1], "utf8");
const parsed = JSON.parse(raw);
if (
  parsed === null ||
  typeof parsed !== "object" ||
  Array.isArray(parsed) ||
  typeof parsed.openapi !== "string" ||
  parsed.paths === null ||
  typeof parsed.paths !== "object" ||
  Array.isArray(parsed.paths)
) {
  process.exit(1);
}
' "$TMP_SPEC" 2>/dev/null; then
  echo "Error: Contract Dump from '$API_DIR' produced invalid OpenAPI JSON; leaving '$OUTPUT_PATH' untouched." >&2
  exit 1
fi

mv "$TMP_SPEC" "$OUTPUT_PATH"
TMP_SPEC=""

pnpm run generate:api
