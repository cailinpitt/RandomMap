// Offline nearest-town lookup over GeoNames towns of 1,000+ people
// (data/towns.json, built by scripts/build_geodata.js). Replaces Google
// reverse geocoding: no API call, and it names the closest real place instead
// of whichever region happens to contain the point.

const path = require('path')
const { bearing, haversineMi } = require('./geo')
const { countryName } = require('./land')

const towns = require(path.join(__dirname, '..', 'data', 'towns.json'))

const toRad = Math.PI / 180
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// States distinctive enough to stand alone without the country, even where
// there's no flag next to them (the bio's journey list). Elsewhere names
// repeat across countries ("Amazonas" is in Brazil, Colombia, Peru and
// Venezuela), so the list label keeps the country.
const STANDALONE_STATES = new Set(['US', 'CA', 'AU'])

/**
 * Nearest town to a point: { name, countryCode, country, state, label,
 * listLabel, lat, lon, mi, bearingFromTown }.
 *   label      for the post, next to the flag: "Apuí, Amazonas", "Kovel, Ukraine"
 *   listLabel  for places without a flag (bio): "Apuí, Brazil", "Peshtigo, Wisconsin"
 * bearingFromTown is the direction from the town to the point.
 */
const nearestTown = (lat, lon) => {
  // Equirectangular distance is plenty to rank candidates; the winner gets an
  // exact great-circle distance below.
  const cosLat = Math.cos(lat * toRad)
  let best = null
  let bestD = Infinity
  for (const t of towns) {
    let dLon = Math.abs(t[1] - lon)
    if (dLon > 180) dLon = 360 - dLon
    const dx = dLon * cosLat
    const dy = t[0] - lat
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = t
    }
  }
  if (!best) return null
  const [tLat, tLon, name, cc, rawState] = best
  const country = countryName(cc)
  // "Mendoza, Mendoza" / "Yaroslavl, Yaroslavl Oblast" say nothing; use the
  // country instead (except standalone ones, where "New York, New York" is idiomatic).
  const state =
    rawState && !STANDALONE_STATES.has(cc) && fold(rawState).startsWith(fold(name)) ? null : rawState
  return {
    name,
    countryCode: cc,
    country,
    state: state || null,
    label: `${name}, ${state || country || cc}`,
    listLabel: `${name}, ${(STANDALONE_STATES.has(cc) && state) || country || cc}`,
    lat: tLat,
    lon: tLon,
    mi: haversineMi(tLat, tLon, lat, lon),
    bearingFromTown: bearing(tLat, tLon, lat, lon),
  }
}

module.exports = { nearestTown }
