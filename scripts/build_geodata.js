/**
 * Builds the slimmed geodata the bot uses offline:
 *   - Natural Earth 1:50m GeoJSON (public domain, https://www.naturalearthdata.com)
 *   - GeoNames cities1000 (CC BY 4.0, https://www.geonames.org)
 *
 * Usage:
 *   node scripts/build_geodata.js <dir with the inputs below>
 *
 * Download first into one directory:
 *   From github.com/nvkelso/natural-earth-vector, geojson/:
 *     ne_50m_admin_0_countries.geojson
 *     ne_50m_rivers_lake_centerlines.geojson
 *     ne_50m_coastline.geojson
 *   From https://download.geonames.org/export/dump/ (unzipped):
 *     cities1000.txt
 *     admin1CodesASCII.txt
 *
 * Writes:
 *   data/countries.json  — country polygons (land mask + offline country lookup)
 *   data/features.json   — sample points along rivers and coastlines
 *   data/towns.json      — every town of 1,000+ people: [lat, lon, name, iso2, state?]
 *                          (state only for STATE_COUNTRIES)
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
    // Short names, except where they're abbreviated ("Dem. Rep. Congo" →
    // "Democratic Republic of the Congo"); the long forms are often official
    // ("Russian Federation", "Lao PDR") rather than what people say.
    name: /\./.test(p.NAME) || p.NAME === 'United States of America' ? p.NAME_LONG : p.NAME,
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

// --- Towns (GeoNames) ----------------------------------------------------------
// Countries whose towns are labelled with their state/province ("Peshtigo, Wisconsin"
// rather than "Peshtigo, United States").
const STATE_COUNTRIES = new Set(['US', 'CA', 'AU', 'BR', 'MX', 'AR', 'IN', 'CN', 'ID', 'RU'])

const states = new Map()
for (const line of fs.readFileSync(path.join(srcDir, 'admin1CodesASCII.txt'), 'utf8').split('\n')) {
  const [code, name] = line.split('\t')
  if (code && name) states.set(code, name)
}

// Skip neighborhoods (PPLX) and places that no longer exist.
const SKIP_CODES = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH'])
const towns = []
for (const line of fs.readFileSync(path.join(srcDir, 'cities1000.txt'), 'utf8').split('\n')) {
  const f = line.split('\t')
  if (f.length < 15 || f[6] !== 'P' || SKIP_CODES.has(f[7])) continue
  const town = [round(+f[4]), round(+f[5]), f[1], f[8]]
  const state = STATE_COUNTRIES.has(f[8]) && states.get(`${f[8]}.${f[10]}`)
  if (state) town.push(state)
  towns.push(town)
}

const outDir = path.join(__dirname, '..', 'data')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'countries.json'), JSON.stringify(countries))
fs.writeFileSync(path.join(outDir, 'features.json'), JSON.stringify({ rivers, coasts }))
fs.writeFileSync(path.join(outDir, 'towns.json'), JSON.stringify(towns))

console.log(
  `countries: ${countries.length}, river points: ${rivers.length}, ` +
    `coast points: ${coasts.length}, towns: ${towns.length}`
)
