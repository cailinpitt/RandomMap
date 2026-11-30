#!/bin/bash
# Daily off-box backup of randommap.db to Cloudflare R2.
#
# Same approach as the transit-insights repos: SQLite's `VACUUM INTO` takes a
# consistent snapshot (WAL merged in, without blocking the hourly bot), the
# snapshot is integrity-checked, gzipped, and shipped to R2 with rclone. A
# couple of local copies are kept under tmp/ for fast restores.
#
# The DB can mostly be rebuilt from Bluesky with populate_history.js, but the
# weather/elevation/score fields and journey legs only exist here.
#
# One-time setup is in docs/BACKUPS.md. Run from anywhere:
#
#   scripts/backup-db.sh
#
# Env overrides:
#   RCLONE_REMOTE   rclone "remote:bucket" target   (default: r2randommap-db:randommap-db-backups)
#   KEEP_LOCAL      local snapshots to retain        (default: 2)
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB="$REPO_DIR/randommap.db"
WORKDIR="$REPO_DIR/tmp/db-backups"
REMOTE="${RCLONE_REMOTE:-r2randommap-db:randommap-db-backups}"
KEEP_LOCAL="${KEEP_LOCAL:-2}"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="randommap-${STAMP}.sqlite"

# Report every outcome to the dashboard (docs/MONITORING.md): STAGE says how far
# the backup got if it fails. Best-effort; never changes the exit code.
STAGE="start"
STOPS=""
BYTES=""
START_TS="$(date +%s)"
report() {
  local rc=$?
  local ok=false; [ "$rc" -eq 0 ] && ok=true
  node "$REPO_DIR/scripts/push-event.js" backup \
    "{\"ok\":${ok},\"exit\":${rc},\"stage\":\"${STAGE}\",\"stops\":${STOPS:-null},\"bytes\":${BYTES:-null},\"duration_s\":$(( $(date +%s) - START_TS ))}" \
    >/dev/null 2>&1 || true
}
trap report EXIT

if [ ! -f "$DB" ]; then
  echo "$(date -Is) ERROR: DB not found at $DB" >&2
  exit 1
fi

mkdir -p "$WORKDIR"

STAGE="lock"
exec 9>"${WORKDIR}/.backup.lock"
if ! flock -n 9; then
  echo "$(date -Is) ERROR: previous backup still running, skipping" >&2
  exit 1
fi

trap 'rm -f "${WORKDIR}/${OUT}" "${WORKDIR}/${OUT}-journal"' ERR

# 1. Consistent online snapshot (never a raw cp: the -wal file may hold
#    writes the main file doesn't have yet).
STAGE="snapshot"
timeout 10m sqlite3 "$DB" "VACUUM INTO '${WORKDIR}/${OUT}'"

# 2. Verify before trusting it.
STAGE="integrity"
if ! sqlite3 "${WORKDIR}/${OUT}" 'PRAGMA integrity_check;' | grep -qx 'ok'; then
  echo "$(date -Is) ERROR: integrity_check failed for ${OUT}" >&2
  rm -f "${WORKDIR}/${OUT}"
  exit 1
fi
STOPS="$(sqlite3 "${WORKDIR}/${OUT}" 'SELECT COUNT(*) FROM visits;')"

# 3. Compress.
STAGE="compress"
gzip -f "${WORKDIR}/${OUT}"
BYTES="$(stat -c %s "${WORKDIR}/${OUT}.gz")"

# 4. Ship off-box. --s3-no-check-bucket avoids needing ListBuckets on the token.
STAGE="upload"
rclone copy "${WORKDIR}/${OUT}.gz" "${REMOTE}/" --s3-no-check-bucket
STAGE="done"

# 5. Prune local copies (keep newest $KEEP_LOCAL).
ls -1t "${WORKDIR}"/randommap-*.sqlite.gz 2>/dev/null \
  | tail -n +"$((KEEP_LOCAL + 1))" \
  | xargs -r rm -f

echo "$(date -Is) backup ok: ${OUT}.gz (${STOPS} stops) -> ${REMOTE}"
