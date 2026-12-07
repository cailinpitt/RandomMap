// Profile banner: terrain map of the recent journey, with numbered pins and
// the route drawn between them (solid for overland legs, thin for flights).

const sharp = require('sharp')
const { fetchMap } = require('./google')
const { fitView } = require('./geo')
const { isOverland } = require('./journey')

// Bluesky displays banners at 3:1 (recommended 1500x500). Static Maps caps
// each dimension at 640, so request 640x213 at scale=2 (1280x426) and scale it
// up slightly so the map fills the whole banner, no border.
const MAP_W = 640
const MAP_H = 213
const OUT_W = 1500
const OUT_H = 500
const PIN_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray', 'gray']

const pt = (v) => `${v.lat.toFixed(4)},${v.lon.toFixed(4)}`

// Pins are ~40px tall, so keep that much clear above the highest stop.
const fit = (stops) => fitView(stops, MAP_W, MAP_H, { padding: 0.85, maxZoom: 8, topInset: 40 })

/** `recent` is newest first. */
const buildBanner = async (allRecent) => {
  // A short, wide banner can't fit stops spread pole to pole; if so, drop the
  // oldest stops until the rest fit rather than clipping pins off the edge.
  let recent = allRecent
  let view = fit(recent)
  while (!view.fits && recent.length > 2) {
    recent = recent.slice(0, -1)
    view = fit(recent)
  }

  // Route segments, walking oldest → newest. A visit's `leg` describes how the
  // bot got *to* it from the visit before.
  const chrono = recent.slice().reverse()
  const paths = []
  let walkRun = [chrono[0]]
  for (let i = 1; i < chrono.length; i++) {
    const v = chrono[i]
    if (isOverland(v.leg)) {
      walkRun.push(v)
    } else {
      if (walkRun.length > 1) paths.push(walkRun)
      paths.push({ flight: [chrono[i - 1], v] })
      walkRun = [v]
    }
  }
  if (walkRun.length > 1) paths.push(walkRun)

  const extra = paths.map((p) =>
    Array.isArray(p)
      ? `path=color:0xd62828cc%7Cweight:5%7C${p.map(pt).join('%7C')}`
      : `path=color:0x33333377%7Cweight:2%7Cgeodesic:true%7C${p.flight.map(pt).join('%7C')}`
  )
  // Draw oldest pins first so the newest (#1) ends up on top.
  recent
    .map((v, i) => `markers=color:${PIN_COLORS[i] || 'gray'}%7Clabel:${i + 1}%7C${pt(v)}`)
    .reverse()
    .forEach((m) => extra.push(m))

  const raw = await fetchMap({
    lat: view.lat,
    lon: view.lon,
    zoom: view.zoom,
    maptype: 'terrain',
    width: MAP_W,
    height: MAP_H,
    scale: 2,
    extra,
  })

  return sharp(raw)
    .resize(OUT_W, OUT_H, { fit: 'fill' }) // same 3:1 ratio, so no distortion or crop
    .jpeg({ quality: 88, progressive: true })
    .toBuffer()
}

module.exports = { buildBanner }
