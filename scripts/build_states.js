/**
 * Builds data/us-states.json, the US state shapes behind the passport's
 * state stamps (lib/states.js):
 *   Natural Earth 1:10m admin-1 states and provinces (public domain,
 *   https://www.naturalearthdata.com)
 *
 * Usage:
 *   node scripts/build_states.js <dir with ne_10m_admin_1_states_provinces.geojson>
 *
 * Download from github.com/nvkelso/natural-earth-vector, geojson/. The 1:10m
 * shapes, not 1:50m: at 1:50m a stop a mile inside Kansas lands in Colorado.
 *
 * Writes:
 *   data/us-states.json  — [{ postal, name, bbox, polygons }], the 50 states plus DC
 */
const fs = require('fs')
const path = require('path')

const srcDir = process.argv[2]
if (!srcDir) {
  console.error('Usage: node scripts/build_states.js <natural-earth-geojson-dir>')
  process.exit(1)
}

const src = JSON.parse(
  fs.readFileSync(path.join(srcDir, 'ne_10m_admin_1_states_provinces.geojson'), 'utf8')
)

const round = (n) => Math.round(n * 1e4) / 1e4

const states = src.features
  .filter((f) => f.properties.iso_a2 === 'US')
  .map((f) => {
    const p = f.properties
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    let minLon = 180, minLat = 90, maxLon = -180, maxLat = -90
    const polygons = polys.map((rings) =>
      rings.map((ring) =>
        ring.map(([lon, lat]) => {
          const pt = [round(lon), round(lat)]
          minLon = Math.min(minLon, pt[0]); maxLon = Math.max(maxLon, pt[0])
          minLat = Math.min(minLat, pt[1]); maxLat = Math.max(maxLat, pt[1])
          return pt
        })
      )
    )
    return { postal: p.postal, name: p.name, bbox: [minLon, minLat, maxLon, maxLat], polygons }
  })
  .sort((a, b) => a.postal.localeCompare(b.postal))

const out = path.join(__dirname, '..', 'data', 'us-states.json')
fs.writeFileSync(out, JSON.stringify(states))
console.log(`states: ${states.length} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`)
