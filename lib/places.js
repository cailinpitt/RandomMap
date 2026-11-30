// Offline nearest-town lookup over GeoNames towns of 1,000+ people
// (data/towns.json, built by scripts/build_geodata.js). Replaces Google
// reverse geocoding: no API call, and it names the closest real place instead
// of whichever region happens to contain the point.

const path = require('path')
const { bearing, haversineMi } = require('./geo')
const { countryName } = require('./land')

const towns = require(path.join(__dirname, '..', 'data', 'towns.json'))

const toRad = Math.PI / 180

/**
 * Nearest town to a point: { name, countryCode, country, lat, lon, mi,
 * bearingFromTown } where bearingFromTown is the direction from the town to
 * the point (for "12 mi NW of Kovel").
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
  const [tLat, tLon, name, cc] = best
  return {
    name,
    countryCode: cc,
    country: countryName(cc),
    lat: tLat,
    lon: tLon,
    mi: haversineMi(tLat, tLon, lat, lon),
    bearingFromTown: bearing(tLat, tLon, lat, lon),
  }
}

module.exports = { nearestTown }
