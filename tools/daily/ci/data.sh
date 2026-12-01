#!/usr/bin/env bash
# Data phase of the daily run: update the data (new version if the server has news), automatic Fatal squads, and the plan.
# Env: WORK_DIR (default work), FIRST_RUN / FORCE_DATA / FORCE_ALL ("true" or anything else), JOBS (optional threads).
# Writes plan outputs (version, publish, need_best, need_sbc) through tools/daily/plan.cjs.
set -euo pipefail
WORK="${WORK_DIR:-work}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DAILY="$(cd "$HERE/.." && pwd)"
jobs=()
if [ -n "${JOBS:-}" ]; then jobs=(--jobs "$JOBS"); fi

mkdir -p "$WORK/state" "$WORK/out"
before="$(node -e 'try { process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).current || ""); } catch { /* no state yet */ }' "$WORK/state/state.json")"

data_flags=()
force_flags=()
if [ "${FIRST_RUN:-}" = true ] || [ "${FORCE_DATA:-}" = true ] || [ "${FORCE_ALL:-}" = true ]; then data_flags+=(--force-data); fi
if [ "${FORCE_ALL:-}" = true ]; then force_flags+=(--force); fi

node "$DAILY/run.cjs" --out "$WORK/out/data" --state "$WORK/state" --only data "${jobs[@]}" "${data_flags[@]}"
node "$DAILY/run.cjs" --out "$WORK/out/fatal" --state "$WORK/state" --only fatal "${jobs[@]}" "${force_flags[@]}"
node "$DAILY/plan.cjs" --state "$WORK/state" --out "$WORK/out" --before "$before" "${force_flags[@]}"
