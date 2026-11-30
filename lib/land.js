// Offline land mask + country lookup built from Natural Earth
// (see scripts/build_geodata.js).

const path = require('path')
const config = require('./config')
const { randomSpherePoint, destination } = require('./geo')

const countries = require(path.join(__dirname, '..', 'data', 'countries.json'))
const features = require(path.join(__dirname, '..', 'data', 'features.json'))

// Even-odd ray cast across all rings, so holes (lakes, enclaves) count as outside.
const inRings = (rings, lon, lat) => {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        inside = !inside
      }
    }
  }
  return inside
}

/** Country at a point, or null if it's water. */
const countryAt = (lat, lon) => {
  for (const c of countries) {
    const [w, s, e, n] = c.bbox
    if (lon < w || lon > e || lat < s || lat > n) continue
    for (const rings of c.polygons) {
      if (inRings(rings, lon, lat)) {
        // Natural Earth files all of Russia under Europe; east of the Urals is Asia.
        const continent = c.iso2 === 'RU' && lon > 60 ? 'Asia' : c.continent
        return { name: c.name, iso2: c.iso2, continent }
      }
    }
  }
  return null
}

// ISO code → display name, e.g. "CD" → "Democratic Republic of the Congo".
// Some territories share their parent's code (Australia, Ashmore and Cartier
// Islands and Indian Ocean Territories are all "AU"), so a code is named after
// the largest entry that has it.
const bboxArea = ([w, s, e, n]) => (e - w) * (n - s)
const NAMES = new Map()
for (const c of [...countries].filter((c) => c.iso2).sort((a, b) => bboxArea(a.bbox) - bboxArea(b.bbox))) {
  NAMES.set(c.iso2, c.name) // larger entries overwrite smaller ones
}
const displayNames = new Intl.DisplayNames(['en'], { type: 'region' })
const countryName = (iso2) => {
  if (!iso2) return null
  if (NAMES.has(iso2)) return NAMES.get(iso2)
  try {
    return displayNames.of(iso2)
  } catch {
    return iso2
  }
}

const continentAccepts = (continent) =>
  Math.random() < (config.CONTINENT_WEIGHT[continent] ?? 1)

/** Area-weighted random point on land, with per-continent multipliers. */
const randomLandPoint = () => {
  for (let i = 0; i < 20000; i++) {
    const p = randomSpherePoint(config.MAX_ABS_LAT)
    const country = countryAt(p.lat, p.lon)
    if (country && continentAccepts(country.continent)) return { ...p, country }
  }
  throw new Error('Could not find a land point (geodata missing?)')
}

/** Random point a mile or two from a river or coastline, on land. */
const randomFeaturePoint = () => {
  const pool = Math.random() < 0.5 ? features.rivers : features.coasts
  for (let i = 0; i < 200; i++) {
    const [lat, lon, kind] = pool[Math.floor(Math.random() * pool.length)]
    // Jitter so we don't sit exactly on the line every time; coasts get a
    // smaller jitter (miles) so the shoreline stays in frame.
    const mi = Math.random() * (kind === 'coast' ? 1.25 : 2.5)
    const p = destination(lat, lon, Math.random() * 360, mi)
    const country = countryAt(p.lat, p.lon)
    if (country && continentAccepts(country.continent)) return { ...p, country, feature: kind }
  }
  return randomLandPoint()
}

module.exports = { countryAt, countryName, randomFeaturePoint, randomLandPoint }
