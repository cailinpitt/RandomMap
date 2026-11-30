#!/bin/bash
# Restore a randommap.db snapshot from Cloudflare R2.
#
# Usage:
#   scripts/restore-db.sh --list                                  # list snapshots
#   scripts/restore-db.sh                                         # fetch the latest
#   scripts/restore-db.sh randommap-20261130-043100.sqlite.gz     # a specific one
#
# By design this NEVER overwrites the live DB. It downloads, decompresses and
# integrity-checks into tmp/db-backups/, then prints the manual swap-in steps.
#
# Env overrides:
#   RCLONE_REMOTE   rclone "remote:bucket"   (default: r2randommap-db:randommap-db-backups)
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WORKDIR="$REPO_DIR/tmp/db-backups"
REMOTE="${RCLONE_REMOTE:-r2randommap-db:randommap-db-backups}"

if [ "${1:-}" = "--list" ]; then
  rclone lsf "${REMOTE}/" | sort
  exit 0
fi

mkdir -p "$WORKDIR"

NAME="${1:-}"
if [ -z "$NAME" ]; then
  # Filenames are timestamped YYYYMMDD-HHMMSS, so the last one sorted is newest.
  NAME="$(rclone lsf "${REMOTE}/" | sort | tail -1)"
  if [ -z "$NAME" ]; then
    echo "ERROR: no snapshots found in ${REMOTE}" >&2
    exit 1
  fi
  echo "Latest snapshot: $NAME"
fi

rclone copy "${REMOTE}/${NAME}" "$WORKDIR/" --s3-no-check-bucket

GZ="$WORKDIR/$NAME"
RESTORED="${GZ%.gz}"
gunzip -kf "$GZ"

if ! sqlite3 "$RESTORED" 'PRAGMA integrity_check;' | grep -qx 'ok'; then
  echo "ERROR: restored snapshot failed integrity_check: $RESTORED" >&2
  exit 1
fi

echo
echo "Restored + verified: $RESTORED ($(sqlite3 "$RESTORED" 'SELECT COUNT(*) FROM visits;') stops)"
echo
echo "To swap it in as the live DB:"
echo "  1. Stop the bot (comment out the RandomMap cron entry, or wait until"
echo "     a few minutes past :45 when the hourly run has finished)."
echo "  2. rm -f \"$REPO_DIR/randommap.db-wal\" \"$REPO_DIR/randommap.db-shm\""
echo "  3. cp \"$RESTORED\" \"$REPO_DIR/randommap.db\""
echo "  4. Re-enable cron."
