#!/bin/bash
# Publish the website's data to R2 (randommap-data, served at
# https://data.randommap.fyi): archive any new media from Bluesky, export the
# journey JSON, and upload only the data files that changed.
#
# Run by cron a few minutes after each hourly post. The site (GitHub Pages)
# loads this data when someone opens it, so no site rebuild is needed.
#
# Env: RCLONE_REMOTE (default r2randommap-db:randommap-data)
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_DIR"
REMOTE="${RCLONE_REMOTE:-r2randommap-db:randommap-data}"
# Same as the bot's cron line: prefer IPv4 for outgoing requests.
export NODE_OPTIONS="${NODE_OPTIONS:---dns-result-order=ipv4first}"
OUT="$REPO_DIR/tmp/web-data"
mkdir -p tmp

exec 9>"tmp/publish-web.lock"
if ! flock -n 9; then
  echo "$(date -Is) previous publish still running, skipping"
  exit 0
fi

echo "=== $(date -Is) ==="

# Media. New stops first, under their own lock so they're archived even while
# a long backfill holds the main one; then a catch-up batch of anything older
# that's still missing. The export below falls back to Bluesky's copies for
# whatever isn't archived yet.
flock -n tmp/sync-media-recent.lock node scripts/sync-media.js --recent-hours=6 \
  || echo "recent media sync failed"
flock -n tmp/sync-media.lock node scripts/sync-media.js --limit=100 \
  || echo "catch-up media sync skipped (backfill running, or failed)"

# Image features for lookalikes and the color mosaic (new stops only; the
# first run backfills everything, about 3 minutes).
node scripts/image-features.js || echo "image features failed"

rm -rf "$OUT"
node scripts/export-web.js --out="$OUT"

# --checksum compares MD5s, so only changed files are uploaded.
rclone copy "$OUT" "$REMOTE/data" \
  --checksum \
  --s3-no-check-bucket \
  --transfers 32 \
  --header-upload "Cache-Control: public, max-age=60"

echo "$(date -Is) published"
