// Offline US state lookup from Natural Earth (data/us-states.json, built by
// scripts/build_states.js).

const path = require('path')
const { haversineMi } = require('./geo')

const states = require(path.join(__dirname, '..', 'data', 'us-states.json'))

// Even-odd ray cast across all rings, as in lib/land.js.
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

/**
 * The US state at a point: { postal, name }. Pass only points already known
 * to be in the US. The country and state shapes don't line up exactly along
 * coasts and borders, so a point that falls in no state gets the state with
 * the nearest boundary vertex.
 */
const stateAt = (lat, lon) => {
  for (const s of states) {
    const [w, so, e, n] = s.bbox
    if (lon < w || lon > e || lat < so || lat > n) continue
    if (s.polygons.some((rings) => inRings(rings, lon, lat))) return { postal: s.postal, name: s.name }
  }
  let best = null
  let bestMi = Infinity
  for (const s of states) {
    for (const rings of s.polygons) {
      for (const [vLon, vLat] of rings[0]) {
        const mi = haversineMi(lat, lon, vLat, vLon)
        if (mi < bestMi) {
          bestMi = mi
          best = s
        }
      }
    }
  }
  return best && { postal: best.postal, name: best.name }
}

/**
 * The state a stop counts toward on the passport: { postal, name } for a
 * stop in one of the 50 states, else null (other countries, and DC).
 */
const passportState = (lat, lon, countryCode) => {
  if (countryCode !== 'US') return null
  const s = stateAt(lat, lon)
  return s && s.postal !== 'DC' ? s : null
}

module.exports = { passportState, stateAt, states }
