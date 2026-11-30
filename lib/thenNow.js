// "Then and now": the same spot years apart, posted as a crossfade video reply
// when the scene has visibly changed.
//
// Sources, in order:
//   1. Esri World Imagery Wayback: sharp (sub-meter) imagery archived since
//      2014. Its tilemap index says which archived versions actually differ at
//      a tile, so we compare the oldest and newest distinct versions.
//   2. EOX Sentinel-2 cloudless: yearly 10 m global mosaics (2017 onward),
//      CC BY-NC-SA 4.0. Softer, but shows growth, clearing and rivers.
// Most random stops haven't changed, so pairs are gated by a change score.

const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')
const fs = require('fs-extra')
const sharp = require('sharp')
const config = require('./config')
const { count } = require('./telemetry')

const run = promisify(execFile)

const TILE = 256
const SIZE = 640 // output square, px

// --- Tiles -------------------------------------------------------------------

const tileXY = (lat, lon, z) => {
  const n = 2 ** z
  const r = (lat * Math.PI) / 180
  const x = ((lon + 180) / 360) * n
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n
  return { x, y }
}

/**
 * Fetch a 3x3 block of tiles around the point and crop a SIZE square centered
 * on it. `urlFor(z, x, y)` builds a tile URL. Returns a JPEG buffer or null.
 */
const mosaic = async (lat, lon, z, urlFor, counter) => {
  const { x, y } = tileXY(lat, lon, z)
  const cx = Math.floor(x)
  const cy = Math.floor(y)
  const n = 2 ** z
  const tiles = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = (((cx + dx) % n) + n) % n
      const ty = cy + dy
      if (ty < 0 || ty >= n) return null
      count(counter)
      const res = await fetch(urlFor(z, tx, ty))
      if (!res.ok) {
        count(`${counter}_errors`)
        return null
      }
      tiles.push({
        input: Buffer.from(await res.arrayBuffer()),
        left: (dx + 1) * TILE,
        top: (dy + 1) * TILE,
      })
    }
  }
  const full = await sharp({ create: { width: TILE * 3, height: TILE * 3, channels: 3, background: '#000' } })
    .composite(tiles)
    .png()
    .toBuffer()
  // Point's pixel position inside the 3x3 block.
  const px = Math.round((x - cx + 1) * TILE)
  const py = Math.round((y - cy + 1) * TILE)
  const half = SIZE / 2
  const left = Math.max(0, Math.min(TILE * 3 - SIZE, px - half))
  const top = Math.max(0, Math.min(TILE * 3 - SIZE, py - half))
  return sharp(full).extract({ left, top, width: SIZE, height: SIZE }).jpeg({ quality: 90 }).toBuffer()
}

// --- Change score ----------------------------------------------------------------

/**
 * How much the *structure* of a place changed: roads, buildings, field lines,
 * riverbanks. Colour changes (crops, seasons, a different satellite's
 * palette) are ignored by comparing edge maps instead of pixels, at a coarse
 * scale so a sharper newer sensor doesn't count as change.
 *
 * edgeShift returns the fraction of strong edges in either image with no
 * matching edge nearby in the other (0 = identical layout, ~1 = nothing in common).
 */
const EDGE_GRID = 128
const edgeMap = async (buf) => {
  const sobel = (kernel) =>
    sharp(buf)
      .greyscale()
      .resize(EDGE_GRID, EDGE_GRID)
      .blur(0.8)
      .convolve({ width: 3, height: 3, kernel, offset: 128 })
      .raw()
      .toBuffer()
  const [gx, gy] = await Promise.all([
    sobel([-1, 0, 1, -2, 0, 2, -1, 0, 1]),
    sobel([-1, -2, -1, 0, 0, 0, 1, 2, 1]),
  ])
  const mag = new Float64Array(gx.length)
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(gx[i] - 128, gy[i] - 128)
  // Strong edges = top 15% of this image's own gradients, so contrast
  // differences between sensors don't matter.
  const cut = Float64Array.from(mag).sort()[Math.floor(mag.length * 0.85)]
  return mag.map((m) => (m > cut && m > 6 ? 1 : 0))
}

// Is there an edge within `r` cells of i?
const near = (edges, i, r) => {
  const x = i % EDGE_GRID
  const y = Math.floor(i / EDGE_GRID)
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx
      const yy = y + dy
      if (xx >= 0 && yy >= 0 && xx < EDGE_GRID && yy < EDGE_GRID && edges[yy * EDGE_GRID + xx]) return true
    }
  }
  return false
}

// Average gradient strength after contrast normalisation: how much
// structure (buildings, roads, field edges) the scene has.
const detail = async (buf) => {
  const g = await sharp(buf).greyscale().resize(EDGE_GRID, EDGE_GRID).normalise().blur(0.8).raw().toBuffer()
  const k = (kernel) =>
    sharp(g, { raw: { width: EDGE_GRID, height: EDGE_GRID, channels: 1 } })
      .convolve({ width: 3, height: 3, kernel, offset: 128 })
      .raw()
      .toBuffer()
  const [gx, gy] = await Promise.all([k([-1, 0, 1, -2, 0, 2, -1, 0, 1]), k([-1, -2, -1, 0, 0, 0, 1, 2, 1])])
  let sum = 0
  for (let i = 0; i < gx.length; i++) sum += Math.hypot(gx[i] - 128, gy[i] - 128)
  return sum / gx.length
}

/**
 * { growth, shift }: growth = detail now / detail then (built-up or cleared
 * land adds structure); shift = fraction of strong edges with no match in the
 * other image (things moved, e.g. a river channel).
 */
const changeScore = async (a, b) => {
  const [da, db] = await Promise.all([detail(a), detail(b)])
  return { growth: db / (da || 1), shift: await edgeShift(a, b) }
}

const edgeShift = async (a, b) => {
  const [ea, eb] = await Promise.all([edgeMap(a), edgeMap(b)])
  let total = 0
  let unmatched = 0
  for (let i = 0; i < ea.length; i++) {
    if (ea[i]) {
      total++
      if (!near(eb, i, 2)) unmatched++
    }
    if (eb[i]) {
      total++
      if (!near(ea, i, 2)) unmatched++
    }
  }
  return total ? unmatched / total : 0
}

/** Mostly cloud/haze: too many near-white pixels to compare. */
const cloudy = async (buf) => {
  const { data } = await sharp(buf).greyscale().resize(100, 100).raw().toBuffer({ resolveWithObject: true })
  let bright = 0
  for (const v of data) if (v > 215) bright++
  return bright / data.length > 0.08
}

/** Fraction of near-uniform pixels (blank tiles, cloud, snow): too plain to compare. */
const isBlank = async (buf) => {
  const { channels } = await sharp(buf).greyscale().stats()
  return channels[0].stdev < 3
}

// --- Esri Wayback ------------------------------------------------------------------

const WAYBACK_CONFIG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json'
const WAYBACK_MAPSERVER = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer'

const waybackReleases = async () => {
  count('wayback')
  const cfg = await (await fetch(WAYBACK_CONFIG)).json()
  return Object.entries(cfg)
    .map(([rel, v]) => ({
      rel: +rel,
      date: (v.itemTitle.match(/\d{4}-\d\d-\d\d/) || [])[0],
      url: v.itemURL,
      metadataUrl: v.metadataLayerUrl,
    }))
    .filter((r) => r.date)
    .sort((a, b) => b.date.localeCompare(a.date)) // newest first
}

/**
 * Releases whose imagery actually differs at this tile, newest first. Walks
 * Wayback's tilemap index: each lookup names the closest release at or before
 * the queried one that changed this tile; then continue from the one before it.
 */
const distinctReleases = async (releases, z, x, y) => {
  const out = []
  let i = 0
  while (i < releases.length && out.length < 60) {
    count('wayback')
    const res = await fetch(`${WAYBACK_MAPSERVER}/tilemap/${releases[i].rel}/${z}/${y}/${x}`)
    if (!res.ok) break
    const t = await res.json()
    if (!t.data?.[0]) break
    const sel = t.select?.[0] ? +t.select[0] : releases[i].rel
    const idx = releases.findIndex((r) => r.rel === sel)
    if (idx < 0) break
    out.push(releases[idx])
    i = idx + 1
  }
  return out
}

/** Acquisition year of the imagery at a point in a release (falls back to release year). */
const acquisitionYear = async (release, lat, lon, z) => {
  try {
    const layer = Math.min(23 - z, 13)
    const params = new URLSearchParams({
      f: 'json',
      where: '1=1',
      outFields: 'SRC_DATE2',
      geometry: JSON.stringify({ spatialReference: { wkid: 4326 }, x: lon, y: lat }),
      returnGeometry: 'false',
      geometryType: 'esriGeometryPoint',
      spatialRel: 'esriSpatialRelIntersects',
    })
    count('wayback')
    const j = await (await fetch(`${release.metadataUrl}/${layer}/query?${params}`)).json()
    const ms = j.features?.[0]?.attributes?.SRC_DATE2
    if (ms) return new Date(ms).getUTCFullYear()
  } catch {
    // fall through
  }
  return +release.date.slice(0, 4)
}

const fromWayback = async (lat, lon, z) => {
  const releases = await waybackReleases()
  const { x, y } = tileXY(lat, lon, z)
  const distinct = await distinctReleases(releases, z, Math.floor(x), Math.floor(y))
  if (distinct.length < 2) return null
  const newest = distinct[0]
  const oldest = distinct[distinct.length - 1]
  const [thenYear, nowYear] = await Promise.all([
    acquisitionYear(oldest, lat, lon, z),
    acquisitionYear(newest, lat, lon, z),
  ])
  if (nowYear - thenYear < config.THEN_NOW_MIN_YEARS) return null

  const urlFor = (r) => (zz, tx, ty) => r.url.replace('{level}', zz).replace('{row}', ty).replace('{col}', tx)
  const then = await mosaic(lat, lon, z, urlFor(oldest), 'wayback')
  const now = await mosaic(lat, lon, z, urlFor(newest), 'wayback')
  if (!then || !now) return null
  return {
    then,
    now,
    thenYear,
    nowYear,
    source: 'wayback',
    credit: 'Imagery: Esri World Imagery Wayback (Esri, Vantor, Earthstar Geographics)',
  }
}

// --- EOX Sentinel-2 cloudless --------------------------------------------------------

const EOX_FIRST_YEAR = 2018 // 2017 tiles come back empty at useful zooms
const eoxUrl = (year) => (z, x, y) =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${year}_3857/default/g/${z}/${y}/${x}.jpg`

let eoxLatest = null
const latestEoxYear = async () => {
  if (eoxLatest) return eoxLatest
  // Newest yearly mosaic that exists (published some months after year end).
  for (let year = new Date().getUTCFullYear(); year > EOX_FIRST_YEAR; year--) {
    count('eox')
    const res = await fetch(eoxUrl(year)(0, 0, 0))
    if (res.ok) return (eoxLatest = year)
  }
  return null
}

const fromEox = async (lat, lon, z) => {
  const nowYear = await latestEoxYear()
  if (!nowYear) return null
  // 10 m pixels: past zoom 13 it's just upscaled blur.
  const ez = Math.min(z, 13)
  const then = await mosaic(lat, lon, ez, eoxUrl(EOX_FIRST_YEAR), 'eox')
  const now = await mosaic(lat, lon, ez, eoxUrl(nowYear), 'eox')
  if (!then || !now) return null
  return {
    then,
    now,
    thenYear: EOX_FIRST_YEAR,
    nowYear,
    source: 'eox',
    credit: `Imagery: Sentinel-2 cloudless by EOX (s2maps.eu), modified Copernicus Sentinel data ${EOX_FIRST_YEAR} & ${nowYear}, CC BY-NC-SA 4.0`,
  }
}

// --- Public ----------------------------------------------------------------------------

/**
 * Find a then/now pair worth posting for this stop. Returns
 * { then, now, thenYear, nowYear, source, credit, score: { growth, shift } } or null.
 */
const findThenNow = async (lat, lon, zoom) => {
  const sources = { wayback: fromWayback, eox: fromEox }
  for (const name of config.THEN_NOW_SOURCES) {
    const fn = sources[name]
    try {
      const pair = await fn(lat, lon, zoom)
      if (!pair) {
        console.log(`  Then/now (${name}): no usable pair`)
        continue
      }
      if ((await isBlank(pair.then)) || (await isBlank(pair.now))) {
        console.log(`  Then/now (${name}): blank imagery`)
        continue
      }
      if ((await cloudy(pair.then)) || (await cloudy(pair.now))) {
        console.log(`  Then/now (${name}): too cloudy`)
        continue
      }
      const score = await changeScore(pair.then, pair.now)
      console.log(
        `  Then/now (${name}): ${pair.thenYear} → ${pair.nowYear}, growth ×${score.growth.toFixed(2)} ` +
          `(need ${config.THEN_NOW_MIN_GROWTH}), shift ${score.shift.toFixed(2)} (need ${config.THEN_NOW_MIN_SHIFT})`
      )
      if (score.growth >= config.THEN_NOW_MIN_GROWTH || score.shift >= config.THEN_NOW_MIN_SHIFT) {
        return { ...pair, score }
      }
    } catch (err) {
      console.log(`  Then/now (${name}) failed:`, err.message)
    }
  }
  return null
}

/** Year label burned into the bottom-left corner. */
const labelled = (buf, text) =>
  sharp(buf)
    .composite([
      {
        input: Buffer.from(
          `<svg width="${SIZE}" height="${SIZE}"><rect x="16" y="${SIZE - 76}" width="${text.length * 26 + 28}" height="58" rx="10" fill="black" fill-opacity="0.6"/>` +
            `<text x="30" y="${SIZE - 32}" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="40" font-weight="bold" fill="white">${text}</text></svg>`
        ),
        top: 0,
        left: 0,
      },
    ])
    .jpeg({ quality: 92 })
    .toBuffer()

/** Crossfade mp4: hold "then", fade, hold "now". Returns { buffer, width, height }. */
const buildCrossfade = async (pair, workDir) => {
  const a = path.join(workDir, 'then.jpg')
  const b = path.join(workDir, 'now.jpg')
  const out = path.join(workDir, 'thennow.mp4')
  await fs.writeFile(a, await labelled(pair.then, String(pair.thenYear)))
  await fs.writeFile(b, await labelled(pair.now, String(pair.nowYear)))
  await run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-loop', '1', '-t', '3', '-i', a,
    '-loop', '1', '-t', '4.5', '-i', b,
    '-filter_complex', '[0][1]xfade=transition=fade:duration=1.5:offset=1.5,format=yuv420p',
    '-r', '30', '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart',
    out,
  ])
  return { buffer: await fs.readFile(out), width: SIZE, height: SIZE }
}

module.exports = { buildCrossfade, changeScore, findThenNow, fromEox, fromWayback }
