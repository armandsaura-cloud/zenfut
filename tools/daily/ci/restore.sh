#!/usr/bin/env bash
# Restores the runner state from the newest published data package (the release is the source of truth).
# Env: GH_TOKEN, GH_REPO (gh), WORK_DIR (default work), PUBLIC_KEY_FILE (default keys/package-ed25519.pub.pem).
# Outputs (GITHUB_OUTPUT or stdout): first_run, prev_tag, prev_sequence. Any verification failure stops the job: it never
# falls back to "first run", which would restart the sequence numbers.
set -euo pipefail
WORK="${WORK_DIR:-work}"
PUB="${PUBLIC_KEY_FILE:-keys/package-ed25519.pub.pem}"
OUT="${GITHUB_OUTPUT:-/dev/stdout}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"

mkdir -p "$WORK"
tags="$(gh release list --limit 100 --json tagName | node "$HERE/release-tags.cjs")"
tag="$(printf '%s\n' "$tags" | head -n 1)"

if [ -z "$tag" ]; then
  echo "Ningún release datos-* todavía: primera ejecución, se parte de los datos incluidos en el repositorio."
  { echo "first_run=true"; echo "prev_tag="; echo "prev_sequence=0"; } >> "$OUT"
  exit 0
fi

echo "Último paquete publicado: $tag"
rm -rf "$WORK/prev" "$WORK/state"
gh release download "$tag" --dir "$WORK/prev" --pattern manifest.json --pattern manifest.sig --pattern package.json.gz
node "$ROOT/tools/daily/unpack.cjs" "$WORK/prev" --pub "$PUB" --state "$WORK/state"
sequence="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).sequence))' "$WORK/prev/manifest.json")"
case "$sequence" in ''|*[!0-9]*) echo "secuencia no válida en el manifest" >&2; exit 1;; esac
{ echo "first_run=false"; echo "prev_tag=$tag"; echo "prev_sequence=$sequence"; } >> "$OUT"
