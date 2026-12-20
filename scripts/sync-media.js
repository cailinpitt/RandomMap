// Archive each stop's media from Bluesky into the randommap-data R2 bucket for
// the website: the images from the post and its views reply, plus any video
// replies (zoom-in, then-and-now). Same script for the one-time backfill and the hourly run;
// progress is recorded in the media / media_sync tables, so it resumes.
//
//   node scripts/sync-media.js [--limit=N] [--recent-hours=H] [--stage-only]
//
// Run from the repo root (uses ./randommap.db). Newest stops go first.
//   --limit=N          archive at most N stops this run
//   --recent-hours=H   only stops posted in the last H hours (the hourly job
//                      uses this so new stops are archived even while a long
//                      backfill is running)
//   --stage-only   write files to tmp/media-stage but don't upload or record
//
// Bucket layout (served at https://data.randommap.fyi):
//   originals/<n>/<kind>.<png|jpg>   images exactly as posted
//   media/<n>/<kind>.webp            web version, original size
//   media/<n>/<kind>-400.webp        thumbnail
//   media/<n>/<kind>.mp4             videos as posted
//   media/<n>/<kind>-poster.webp     first frame of a video
//
// Env: RCLONE_REMOTE (default r2randommap-db:randommap-data)

const fs = require('fs-extra')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')
const sharp = require('sharp')
const { open } = require('../lib/history')

const run = promisify(execFile)
const REMOTE = process.env.RCLONE_REMOTE || 'r2randommap-db:randommap-data'
// Separate staging dirs so a recent-only run and a backfill can run at once.
const STAGE = path.resolve(process.argv.some((a) => a.startsWith('--recent-hours=')) ? 'tmp/media-stage-recent' : 'tmp/media-stage')
const BATCH = 40 // stops per upload batch
const VIEWS_WAIT_MS = 30 * 60e3
const API = 'https://public.api.bsky.app/xrpc'

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}`))
const LIMIT = arg('limit=') ? +arg('limit=').split('=')[1] : Infinity
const RECENT_HOURS = arg('recent-hours=') ? +arg('recent-hours=').split('=')[1] : null
const STAGE_ONLY = !!arg('stage-only')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Retries transient errors with backoff (2s, 4s, ... ~1 min).
const getJSON = async (url, tries = 6) => {
  for (let i = 0; ; i++) {
    const res = await fetch(url)
    if (res.ok) return res.json()
    if (i >= tries || ![429, 500, 502, 503, 504].includes(res.status)) throw new Error(`HTTP ${res.status} ${url.split('?')[0]}`)
    await sleep(2000 * 2 ** i)
  }
}

const getBlob = async (pds, did, cid, tries = 6) => {
  for (let i = 0; ; i++) {
    const res = await fetch(`${pds}/xrpc/com.atproto.sync.getBlob?did=${did}&cid=${cid}`)
    if (res.ok) return Buffer.from(await res.arrayBuffer())
    if (i >= tries || ![429, 500, 502, 503, 504].includes(res.status)) throw new Error(`getBlob ${cid}: HTTP ${res.status}`)
    await sleep(2000 * 2 ** i)
  }
}

const pdsFor = async (did) => {
  const doc = await getJSON(`https://plc.directory/${did}`)
  return doc.service.find((s) => s.id === '#atproto_pds').serviceEndpoint
}

// Old posts: satellite, hybrid, terrain. Newer: satellite, hybrid, locator, street.
const imageKind = (i, alt = '') => (/street-level/i.test(alt) ? 'street' : ['satellite', 'hybrid', 'locator', 'street'][i] || `image${i}`)
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4' }

const writeStaged = async (rel, buf) => {
  const p = path.join(STAGE, rel)
  await fs.ensureDir(path.dirname(p))
  await fs.writeFile(p, buf)
}

/** Original + web + thumb for one image. Returns the media row (minus n/idx). */
const stageImage = async ({ n, kind, buf, mime }) => {
  const ext = EXT[mime] || 'bin'
  const base = `media/${n}/${kind}`
  await writeStaged(`originals/${n}/${kind}.${ext}`, buf)
  await writeStaged(`${base}.webp`, await sharp(buf).webp({ quality: 74 }).toBuffer())
  await writeStaged(`${base}-400.webp`, await sharp(buf).resize(400, 400, { fit: 'inside' }).webp({ quality: 78 }).toBuffer())
  return { original: `originals/${n}/${kind}.${ext}`, full: `${base}.webp`, thumb: `${base}-400.webp` }
}

/** The mp4 as posted plus a poster frame. */
const stageVideo = async ({ n, kind, buf }) => {
  const base = `media/${n}/${kind}`
  await writeStaged(`${base}.mp4`, buf)
  const tmp = path.join(STAGE, `${base}.mp4`)
  const frame = path.join(STAGE, `${base}-frame.png`)
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-frames:v', '1', frame])
  await writeStaged(`${base}-poster.webp`, await sharp(frame).resize(720, 720, { fit: 'inside' }).webp({ quality: 80 }).toBuffer())
  await fs.remove(frame)
  return { original: `${base}.mp4`, full: `${base}.mp4`, thumb: `${base}-poster.webp` }
}

const upload = async () => {
  if (STAGE_ONLY) return
  await run('rclone', [
    'copy', STAGE, REMOTE,
    '--s3-no-check-bucket',
    '--transfers', '16',
    '--header-upload', 'Cache-Control: public, max-age=31536000, immutable',
  ], { maxBuffer: 1 << 26 })
  await fs.emptyDir(STAGE)
}

// --- Video replies --------------------------------------------------------------------
// Walk the bot's own replies (newest first) until reaching one already archived.
const syncVideos = async (db, did, pds, byUri) => {
  const known = new Set(db.prepare('SELECT source FROM media WHERE kind IN (\'zoom\', \'thennow\')').all().map((r) => r.source))
  const found = []
  let cursor
  let done = false
  while (!done) {
    const qs = new URLSearchParams({ actor: did, limit: '100', filter: 'posts_with_replies' })
    if (cursor) qs.set('cursor', cursor)
    const page = await getJSON(`${API}/app.bsky.feed.getAuthorFeed?${qs}`)
    for (const { post: p } of page.feed) {
      if (p.author.did !== did || !p.record.reply || !p.record.embed?.video) continue
      if (known.has(p.uri)) {
        done = true
        break
      }
      const n = byUri.get(p.record.reply.root.uri)
      if (n) found.push({ n, p })
    }
    cursor = page.cursor
    if (!cursor) done = true
  }
  if (!found.length) return 0

  const insert = db.prepare(`INSERT OR REPLACE INTO media (n, kind, idx, source, alt, caption, w, h, original, full, thumb, t)
    VALUES (:n, :kind, :idx, :source, :alt, :caption, :w, :h, :original, :full, :thumb, :t)`)
  const rows = []
  for (const { n, p } of found) {
    const v = p.record.embed
    const kind = p.record.text.startsWith('🕰') ? 'thennow' : 'zoom'
    const buf = await getBlob(pds, did, v.video.ref.$link)
    const paths = await stageVideo({ n, kind, buf })
    rows.push({
      n, kind, idx: kind === 'zoom' ? 10 : 11, source: p.uri, alt: v.alt || '', caption: p.record.text,
      w: v.aspectRatio?.width ?? null, h: v.aspectRatio?.height ?? null, ...paths, t: Date.parse(p.record.createdAt),
    })
  }
  await upload()
  if (!STAGE_ONLY) for (const r of rows) insert.run(r)
  return rows.length
}

// --- Main -------------------------------------------------------------------------------
const main = async () => {
  const db = open()
  const since = RECENT_HOURS ? Date.now() - RECENT_HOURS * 3600e3 : 0
  const visits = db
    .prepare('SELECT n, uri, views_uri, timestamp FROM visits WHERE uri IS NOT NULL AND timestamp >= ? ORDER BY n DESC')
    .all(since)
  if (!visits.length) return console.log('No stops with posts yet')
  const did = visits[0].uri.split('/')[2]
  const pds = await pdsFor(did)
  const byUri = new Map(visits.map((v) => [v.uri, v.n]))

  await fs.emptyDir(STAGE)
  const videos = await syncVideos(db, did, pds, byUri)
  if (videos) console.log(`Archived ${videos} video${videos === 1 ? '' : 's'}`)

  const synced = new Set(db.prepare('SELECT n FROM media_sync').all().map((r) => r.n))
  const todo = visits.filter((v) => !synced.has(v.n)).slice(0, LIMIT)
  if (!todo.length) {
    return console.log(RECENT_HOURS ? `No unarchived stops from the last ${RECENT_HOURS} hours` : 'All stop images archived')
  }
  console.log(`Archiving images for ${todo.length} stop${todo.length === 1 ? '' : 's'}...`)

  const insert = db.prepare(`INSERT OR REPLACE INTO media (n, kind, idx, source, alt, caption, w, h, original, full, thumb, t)
    VALUES (:n, :kind, :idx, :source, :alt, NULL, :w, :h, :original, :full, :thumb, :t)`)
  const mark = db.prepare('INSERT OR REPLACE INTO media_sync (n, status, at) VALUES (?, ?, ?)')

  let doneCount = 0
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH)
    const rows = []
    const statuses = []
    // getPosts takes up to 25 uris, and a stop can have two: the post and its views reply.
    for (let j = 0; j < batch.length; j += 12) {
      const chunk = batch.slice(j, j + 12)
      const qs = chunk.flatMap((v) => [v.uri, v.views_uri]).filter(Boolean).map((u) => `uris=${encodeURIComponent(u)}`).join('&')
      let posts
      try {
        ;({ posts } = await getJSON(`${API}/app.bsky.feed.getPosts?${qs}`))
      } catch (err) {
        // Bluesky API hiccup: skip these stops; the next run retries them.
        console.log(`  Skipping stops #${chunk[0].n}–#${chunk.at(-1).n} for now: ${err.message}`)
        continue
      }
      const byPost = new Map(posts.map((p) => [p.uri, p]))
      for (const v of chunk) {
        const p = byPost.get(v.uri)
        // Satellite from the post, then the rest from the views reply.
        const views = byPost.get(v.views_uri)
        const images = [p, views].flatMap((x) =>
          (x?.record.embed?.images || []).map((im) => ({ ...im, source: x.uri }))
        )
        // A new stop's views reply may not be up (or indexed) yet: leave it for the next run.
        const waiting = v.views_uri ? !views : images.length === 1
        if (waiting && Date.now() - v.timestamp < VIEWS_WAIT_MS) continue
        if (!p || !images.length) {
          statuses.push([v.n, 'missing'])
          continue
        }
        const t = Date.parse(p.record.createdAt)
        let staged
        try {
          staged = await Promise.all(
          images.map(async (im, idx) => {
            const kind = imageKind(idx, im.alt)
            const buf = await getBlob(pds, did, im.image.ref.$link)
            const paths = await stageImage({ n: v.n, kind, buf, mime: im.image.mimeType })
            return {
              n: v.n, kind, idx, source: im.source, alt: im.alt || '',
              w: im.aspectRatio?.width ?? null, h: im.aspectRatio?.height ?? null, ...paths, t,
            }
          })
          )
        } catch (err) {
          // Leave it unmarked so the next run retries it.
          console.log(`  Stop #${v.n} failed, will retry: ${err.message}`)
          continue
        }
        rows.push(...staged)
        statuses.push([v.n, 'done'])
      }
    }
    await upload()
    if (!STAGE_ONLY) {
      db.exec('BEGIN')
      for (const r of rows) insert.run(r)
      for (const [n, status] of statuses) mark.run(n, status, Date.now())
      db.exec('COMMIT')
    }
    doneCount += batch.length
    console.log(`  ${doneCount}/${todo.length} stops (through #${batch.at(-1).n})`)
  }
  console.log('Done')
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
