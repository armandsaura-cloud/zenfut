#!/usr/bin/env bash
# Publish phase of the daily run: join the Best parts, package, sign, verify, scan, publish the release, prune old ones.
# Env: GH_TOKEN, GH_REPO (gh); PACKAGE_SIGNING_KEY (Ed25519 PEM; never printed); VERSION (version in use, from the plan);
#      PREV_SEQUENCE (sequence of the latest published package, 0 if none); NEED_BEST / NEED_SBC ("true" or not);
#      WORK_DIR (default work); PUBLIC_KEY_FILE (default keys/package-ed25519.pub.pem); TARGET_SHA (commit the tag points at,
#      optional); KEEP (releases to keep, default 14); STAMP (UTC "YYYYMMDD-HHMM", default now; for tests).
# Expects in WORK_DIR: state/ and out/ (data job), shards/ (Best parts, when NEED_BEST) and sbc/sbc_solutions.json (when NEED_SBC).
set -euo pipefail
WORK="${WORK_DIR:-work}"
PUB="${PUBLIC_KEY_FILE:-keys/package-ed25519.pub.pem}"
KEEP="${KEEP:-14}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DAILY="$(cd "$HERE/.." && pwd)"

case "${VERSION:-}" in ''|*[!A-Za-z0-9._-]*|*..*) echo "VERSION no válida" >&2; exit 1;; esac
case "${PREV_SEQUENCE:-}" in ''|*[!0-9]*) echo "PREV_SEQUENCE no válida" >&2; exit 1;; esac
case "$KEEP" in ''|*[!0-9]*) echo "KEEP no válido" >&2; exit 1;; esac
if [ -z "${PACKAGE_SIGNING_KEY:-}" ]; then echo "falta PACKAGE_SIGNING_KEY" >&2; exit 1; fi
sequence=$((PREV_SEQUENCE + 1))

if [ "${NEED_BEST:-}" = true ]; then
  shopt -s nullglob
  parts=("$WORK"/shards/fatal_best.shard-*.json)
  shopt -u nullglob
  if [ "${#parts[@]}" -eq 0 ]; then echo "no hay partes de Best en $WORK/shards" >&2; exit 1; fi
  node "$DAILY/run.cjs" merge --state "$WORK/state" --out "$WORK/out/merge" "${parts[@]}"
fi
if [ "${NEED_SBC:-}" = true ]; then
  if [ ! -f "$WORK/sbc/sbc_solutions.json" ]; then echo "falta sbc_solutions.json del trabajo sbc" >&2; exit 1; fi
  cp "$WORK/sbc/sbc_solutions.json" "$WORK/state/versions/$VERSION/sbc_solutions.json"
fi

rm -rf "$WORK/pkg" "$WORK/check"
node "$DAILY/package.cjs" --state "$WORK/state" --out "$WORK/pkg" --sequence "$sequence"
node "$DAILY/verify.cjs" "$WORK/pkg" --pub "$PUB" --last-sequence "$PREV_SEQUENCE"

# Neutrality: no forbidden word anywhere in what is about to be published (package.cjs already scans the file bytes before
# signing; this is the independent check over the unpacked result, the manifest and the notes). The words are built from pieces.
node "$DAILY/ci/release-notes.cjs" --plan "$WORK/out/plan.json" --run "$WORK/out/data/run.json" --sequence "$sequence" --out "$WORK/notes.txt"
node "$DAILY/unpack.cjs" "$WORK/pkg" --pub "$PUB" --state "$WORK/check"
pattern="mad""fut|triv""ela"
if grep -rIiEl "$pattern" "$WORK/pkg" "$WORK/check" "$WORK/notes.txt"; then
  echo "palabra prohibida en el paquete o en las notas: no se publica" >&2
  exit 1
fi

stamp="${STAMP:-$(TZ=UTC date +%Y%m%d-%H%M)}"
case "$stamp" in [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]) ;; *) echo "STAMP no válido" >&2; exit 1;; esac
tag="datos-$stamp"
target=()
if [ -n "${TARGET_SHA:-}" ]; then target=(--target "$TARGET_SHA"); fi
gh release create "$tag" "$WORK/pkg/manifest.json" "$WORK/pkg/manifest.sig" "$WORK/pkg/package.json.gz" \
  --title "Datos ${stamp:0:4}-${stamp:4:2}-${stamp:6:2} ${stamp:9:2}:${stamp:11:2} UTC" --notes-file "$WORK/notes.txt" --latest "${target[@]}"
echo "Publicado $tag (secuencia $sequence)"

# Keep the newest KEEP data releases (tags datos-*); never fails the job once the new release exists.
if old="$(gh release list --limit 100 --json tagName | node "$HERE/release-tags.cjs" | tail -n +$((KEEP + 1)))"; then
  for stale in $old; do
    gh release delete "$stale" --cleanup-tag --yes || echo "::warning::no se pudo borrar el release $stale"
  done
else
  echo "::warning::no se pudo listar los releases para limpiar los antiguos"
fi
