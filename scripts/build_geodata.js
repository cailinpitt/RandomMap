/**
 * Builds the slimmed geodata the bot samples from, using Natural Earth 1:50m
 * GeoJSON (public domain, https://www.naturalearthdata.com).
 *
 * Usage:
 *   node scripts/build_geodata.js <dir containing the three .geojson files>
 *
 * Download first (from github.com/nvkelso/natural-earth-vector, geojson/):
 *   ne_50m_admin_0_countries.geojson
 *   ne_50m_rivers_lake_centerlines.geojson
 *   ne_50m_coastline.geojson
 *
 * Writes:
 *   data/countries.json  — country polygons (land mask + offline country lookup)
 *   data/features.json   — sample points along rivers and coastlines
 */
const fs = require('fs')
const path = require('path')

const srcDir = process.argv[2]
if (!srcDir) {
  console.error('Usage: node scripts/build_geodata.js <natural-earth-geojson-dir>')
  process.exit(1)
}

const read = (name) =>
  JSON.parse(fs.readFileSync(path.join(srcDir, `${name}.geojson`), 'utf8'))

const round = (n) => Math.round(n * 1e4) / 1e4
const roundRing = (ring) => ring.map(([lon, lat]) => [round(lon), round(lat)])

// --- Countries ---------------------------------------------------------------
const countries = read('ne_50m_admin_0_countries').features.map((f) => {
  const p = f.properties
  const polys =
    f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
  const iso2 = /^[A-Z]{2}$/.test(p.ISO_A2_EH) ? p.ISO_A2_EH : null

  let minLon = 180, minLat = 90, maxLon = -180, maxLat = -90
  const polygons = polys.map((rings) => {
    const rr = rings.map(roundRing)
    for (const [lon, lat] of rr[0]) {
      minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon)
      minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat)
    }
    return rr
  })

  return {
    name: p.NAME,
    iso2,
    continent: p.CONTINENT,
    bbox: [minLon, minLat, maxLon, maxLat],
    polygons,
  }
})

// --- Feature points (rivers + coastlines) -----------------------------------
// Keep roughly one vertex every ~15 miles so long features aren't
// over-weighted by vertex density and the file stays small.
const haversineMi = (a, b) => {
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(b[1] - a[1])
  const dLon = toRad(b[0] - a[0])
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.sqrt(h))
}

const samplePoints = (features, kind, spacingMi) => {
  const out = []
  for (const f of features) {
    const lines =
      f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const line of lines) {
      let last = null
      for (const pt of line) {
        if (!last || haversineMi(last, pt) >= spacingMi) {
          // Skip the polar extremes: Static Maps can't render past ~±85°.
          if (Math.abs(pt[1]) <= 82) out.push([round(pt[1]), round(pt[0]), kind])
          last = pt
        }
      }
    }
  }
  return out
}

const rivers = samplePoints(read('ne_50m_rivers_lake_centerlines').features, 'river', 15)
const coasts = samplePoints(read('ne_50m_coastline').features, 'coast', 15)

const outDir = path.join(__dirname, '..', 'data')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'countries.json'), JSON.stringify(countries))
fs.writeFileSync(path.join(outDir, 'features.json'), JSON.stringify({ rivers, coasts }))

console.log(`countries: ${countries.length}, river points: ${rivers.length}, coast points: ${coasts.length}`)
