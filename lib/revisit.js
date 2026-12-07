// "Been here before": when a stop lands near an old one, a side-by-side of
// the old stop's satellite image (left) and this one's (right), for a reply.
//
// The old image comes from the website's media archive (scripts/sync-media.js,
// served from MEDIA_BASE), or the local thumbnail if it's recent enough to
// still have one. No Google calls.

const path = require('path')
const fs = require('fs-extra')
const sharp = require('sharp')
const config = require('./config')
const { archivedMedia } = require('./history')

const SIDE = 640
const GAP = 8

const oldImage = async (n) => {
  const media = archivedMedia(n, 'satellite')
  const file = media?.full || media?.original
  if (file) {
    try {
      const res = await fetch(`${config.MEDIA_BASE}/${file}`)
      if (res.ok) return Buffer.from(await res.arrayBuffer())
      console.log(`  Archived image for stop #${n}: HTTP ${res.status}`)
    } catch (err) {
      console.log(`  Archived image for stop #${n} failed:`, err.message)
    }
  }
  const thumb = path.join(config.THUMB_DIR, `${n}.jpg`)
  return fs.existsSync(thumb) ? fs.readFile(thumb) : null
}

/**
 * Returns { buffer, width, height } (a JPEG), or null when the old stop's
 * image isn't available.
 */
const buildSideBySide = async (oldN, nowJpeg) => {
  const then = await oldImage(oldN)
  if (!then) return null
  const tile = (buf) => sharp(buf).resize(SIDE, SIDE, { fit: 'cover' }).jpeg().toBuffer()
  const width = SIDE * 2 + GAP
  const buffer = await sharp({ create: { width, height: SIDE, channels: 3, background: '#111' } })
    .composite([
      { input: await tile(then), left: 0, top: 0 },
      { input: await tile(nowJpeg), left: SIDE + GAP, top: 0 },
    ])
    .jpeg({ quality: 85 })
    .toBuffer()
  return { buffer, width, height: SIDE }
}

module.exports = { buildSideBySide }
