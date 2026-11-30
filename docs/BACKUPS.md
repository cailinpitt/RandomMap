# Database backups

`randommap.db` holds every stop the bot has made plus a little run state
(banner counter, last recap week). The stops can be roughly rebuilt from
Bluesky with `populate_history.js`, but the weather, elevation, image scores
and journey legs only exist in the DB, so it's backed up off-box to
**Cloudflare R2** daily, the same way as the transit-insights repos.

- `scripts/backup-db.sh`: `VACUUM INTO` snapshot → integrity check → gzip → upload to R2.
- `scripts/restore-db.sh`: pull a snapshot back down and verify it.

`VACUUM INTO` reads in a single transaction, so it gets a consistent copy
(including anything still in the `-wal` file) without blocking the hourly bot.
Never back up with a raw `cp` of the `.db` file.

## One-time setup (on the server)

rclone is already installed on the server.

### 1. Create the R2 bucket + API token (Cloudflare dashboard)

1. **R2 → Create bucket** → name it `randommap-db-backups`.
2. **R2 → Manage R2 API Tokens → Create API Token**:
   - Permission: **Object Read & Write**
   - Scope it to the `randommap-db-backups` bucket only.
   - Save the **Access Key ID**, **Secret Access Key**, and the
     **S3 endpoint** (`https://<account-id>.r2.cloudflarestorage.com`).

### 2. Configure the `r2randommap-db` rclone remote

On the server, with your own credentials. The secret is stored in
`~/.config/rclone/rclone.conf` (mode 600), never in this repo:

```sh
rclone config create r2randommap-db s3 \
  provider=Cloudflare \
  access_key_id=<ACCESS_KEY_ID> \
  secret_access_key=<SECRET_ACCESS_KEY> \
  endpoint=https://<account-id>.r2.cloudflarestorage.com \
  acl=private
```

Verify:

```sh
rclone lsf r2randommap-db:randommap-db-backups   # empty, but no AccessDenied
scripts/backup-db.sh                              # first real backup
scripts/restore-db.sh --list                      # shows the file just uploaded
```

### 3. Retention (R2 lifecycle rule)

The script keeps 2 local copies; remote retention is an R2 lifecycle rule, not
scripted deletes, so the server can't wipe history by accident. In the
dashboard: **R2 → randommap-db-backups → Settings → Object lifecycle rules →
Add rule → delete objects 90 days after creation**, and **abort incomplete
multipart uploads after 1 day**.

A snapshot is well under 1 MB gzipped, so 90 days is a rounding error against
R2's 10 GB free tier.

## Schedule

Daily at 04:31, in `cron/crontab.txt`, after the CTA (04:17) and MARTA (04:23)
backups and well clear of the bot's :45 run. Logs: `cron/backup-db-cron.log`.

## Restoring

```sh
scripts/restore-db.sh --list                                # what's available
scripts/restore-db.sh                                       # fetch + verify the latest
scripts/restore-db.sh randommap-YYYYMMDD-HHMMSS.sqlite.gz   # a specific one
```

The restore script never touches the live DB; it verifies into
`tmp/db-backups/` and prints the swap-in steps.
