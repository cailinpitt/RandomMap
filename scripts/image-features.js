// Image features for the website's "lookalikes" and color mosaic.
//
//   node scripts/image-features.js [--db=PATH] [--limit=N] [--media-base=URL]
//
// For each stop without features yet (newest first), fetch its archived
// 400px satellite thumbnail and record:
//   rgb   mean color [r, g, b]
//   hsv   hue (16 bins, weighted by saturation), saturation (8) and value (16)
//         histograms, each summing to 1: 40 numbers
//   ent   greyscale entropy (detail)
//   edge  mean edge strength (texture)
// Cached in tmp/image-features.json ({ [n]: { rgb, hsv, ent, edge } }), which
// scripts/export-web.js reads. Each stop is analyzed once.

const fs = require('fs')
const path = require('path')
const { DatabaseSync } = require('node:sqlite')
const sharp = require('sharp')

const arg = (name, fallback) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`))
  return a ? a.slice(name.length + 3) : fallback
}

const ROOT = path.join(__dirname, '..')
const DB = arg('db', path.join(ROOT, 'randommap.db'))
const MEDIA_BASE = arg('media-base', 'https://data.randommap.fyi')
const LIMIT = Number(arg('limit', Infinity))
const CACHE = path.join(ROOT, 'tmp', 'image-features.json')
const CONCURRENCY = 8
const SIZE = 64

const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d

const analyze = async (buf) => {
  const { data } = await sharp(buf).resize(SIZE, SIZE, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const px = SIZE * SIZE
  const hue = new Array(16).fill(0)
  const sat = new Array(8).fill(0)
  const val = new Array(16).fill(0)
  const grey = new Float32Array(px)
  let r = 0
  let g = 0
  let b = 0
  let hueWeight = 0
  for (let i = 0; i < px; i++) {
    const R = data[i * 3]
    const G = data[i * 3 + 1]
    const B = data[i * 3 + 2]
    r += R
    g += G
    b += B
    grey[i] = 0.299 * R + 0.587 * G + 0.114 * B
    const max = Math.max(R, G, B)
    const min = Math.min(R, G, B)
    const S = max ? (max - min) / max : 0
    val[Math.min(15, max >> 4)]++
    sat[Math.min(7, Math.floor(S * 8))]++
    if (max > min) {
      let H
      if (max === R) H = ((G - B) / (max - min) + 6) % 6
      else if (max === G) H = (B - R) / (max - min) + 2
      else H = (R - G) / (max - min) + 4
      hue[Math.min(15, Math.floor((H / 6) * 16))] += S
      hueWeight += S
    }
  }
  const norm = (arr, total) => arr.map((c) => round(total ? c / total : 0))
  // Greyscale entropy over 32 levels.
  const levels = new Array(32).fill(0)
  for (const v of grey) levels[Math.min(31, v >> 3)]++
  let ent = 0
  for (const c of levels) if (c) ent -= (c / px) * Math.log2(c / px)
  // Mean absolute Laplacian: how busy the texture is.
  let edge = 0
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const i = y * SIZE + x
      edge += Math.abs(4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - SIZE] - grey[i + SIZE])
    }
  }
  edge /= (SIZE - 2) ** 2
  return {
    rgb: [Math.round(r / px), Math.round(g / px), Math.round(b / px)],
    hsv: [...norm(hue, hueWeight), ...norm(sat, px), ...norm(val, px)],
    ent: round(ent, 3),
    edge: round(edge, 2),
  }
}

const main = async () => {
  const db = new DatabaseSync(DB, { readOnly: true })
  // Only stops whose satellite image is archived on R2.
  const ns = db
    .prepare("SELECT DISTINCT n FROM media WHERE kind = 'satellite' ORDER BY n DESC")
    .all()
    .map((r) => r.n)
  let cache = {}
  try {
    cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'))
  } catch {}
  const todo = ns.filter((n) => !cache[n]).slice(0, LIMIT)
  if (!todo.length) return console.log('Image features: up to date')
  console.log(`Image features: ${todo.length} to analyze`)

  let done = 0
  let failed = 0
  const save = () => {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true })
    fs.writeFileSync(CACHE + '.tmp', JSON.stringify(cache))
    fs.renameSync(CACHE + '.tmp', CACHE)
  }
  const queue = [...todo]
  const worker = async () => {
    while (queue.length) {
      const n = queue.shift()
      try {
        const res = await fetch(`${MEDIA_BASE}/media/${n}/satellite-400.webp`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        cache[n] = await analyze(Buffer.from(await res.arrayBuffer()))
      } catch (err) {
        failed++
        if (failed <= 5) console.log(`  #${n}: ${err.message}`)
      }
      if (++done % 250 === 0) {
        save()
        process.stdout.write(`\r  ${done}/${todo.length}`)
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  save()
  console.log(`\nImage features: ${done - failed} analyzed, ${failed} failed`)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
