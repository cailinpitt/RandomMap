// Decides where the bot goes next. Instead of jumping to a random spot every
// hour, it travels: most stops are 50–280 miles on from the last one,
// roughly continuing the same heading; when the way ahead is all sea it takes
// a ferry to the nearest land; sometimes it takes a flight somewhere new;
// very rarely it visits a landmark or the antipode of the last stop.

const config = require('./config')
const landmarks = require('./landmarks')
const { antipode, bearing, destination, haversineMi } = require('./geo')
const { countryAt, randomFeaturePoint, randomLandPoint } = require('./land')

const randIn = ([a, b]) => a + Math.random() * (b - a)

// Legs that continue overland from the last stop (rather than jumping).
const OVERLAND = new Set(['walk', 'ferry'])
const isOverland = (leg) => OVERLAND.has(leg)

/**
 * Pick from `items` the one used least recently: a random never-used one if
 * any, else the one whose last use (`lastUsed`: key → stop number) is oldest.
 */
const pickLeastRecent = (items, key, lastUsed = new Map()) => {
  const fresh = items.filter((it) => !lastUsed.has(key(it)))
  if (fresh.length) return fresh[Math.floor(Math.random() * fresh.length)]
  return items.reduce((a, b) => (lastUsed.get(key(b)) < lastUsed.get(key(a)) ? b : a))
}

const flight = () => {
  const p = Math.random() < config.FEATURE_BIAS ? randomFeaturePoint() : randomLandPoint()
  return { ...p, leg: 'flight' }
}

const special = (from, usedLandmarks) => {
  // Half the time try the antipode; it's usually ocean, so fall back to a landmark.
  if (from && Math.random() < 0.5) {
    const a = antipode(from.lat, from.lon)
    const country = countryAt(a.lat, a.lon)
    if (country && Math.abs(a.lat) <= config.MAX_ABS_LAT) {
      return { ...a, country, leg: 'antipode' }
    }
  }
  const lm = pickLeastRecent(landmarks, (l) => l.name, usedLandmarks)
  return {
    lat: lm.lat,
    lon: lm.lon,
    zoom: lm.zoom,
    country: countryAt(lm.lat, lm.lon),
    leg: 'landmark',
    landmark: lm.name,
  }
}

/**
 * A walk from `from` heading roughly `heading` (random if null), landing on
 * land. Fans out from the heading, alternating left and
 * right. Returns null if every direction tried is sea.
 */
const walk = (from, heading = null) => {
  const base = heading ?? Math.random() * 360
  for (let i = 0; i < 16; i++) {
    const spread = (i === 0 ? 0 : Math.ceil(i / 2) * 22.5) * (i % 2 ? 1 : -1)
    const h = base + spread + (Math.random() - 0.5) * 40
    const p = destination(from.lat, from.lon, h, randIn(config.WALK_MI))
    if (Math.abs(p.lat) > config.MAX_ABS_LAT) continue
    const country = countryAt(p.lat, p.lon)
    if (country) return { ...p, country, leg: 'walk' }
  }
  return null
}

/**
 * A ferry from `from`: the nearest land within FERRY_MAX_MI, looking up to
 * 60° either side of `heading`. Returns null if there's none.
 */
const ferry = (from, heading = null) => {
  const base = heading ?? Math.random() * 360
  let best = null
  for (const spread of [0, -20, 20, -40, 40, -60, 60]) {
    const h = base + spread
    for (let mi = 15; mi <= config.FERRY_MAX_MI && (!best || mi < best.mi); mi += 5) {
      const p = destination(from.lat, from.lon, h, mi)
      if (Math.abs(p.lat) > config.MAX_ABS_LAT) break
      const country = countryAt(p.lat, p.lon)
      if (country) {
        best = { ...p, country, mi, heading: h }
        break
      }
    }
  }
  if (!best) return null
  // A couple of miles past the shore, if that's still land, so the stop
  // isn't always the waterline.
  const inland = destination(best.lat, best.lon, best.heading, 1 + Math.random() * 3)
  const inlandCountry = countryAt(inland.lat, inland.lon)
  const p = inlandCountry ? { ...inland, country: inlandCountry } : best
  return { lat: p.lat, lon: p.lon, country: p.country, leg: 'ferry' }
}

// --- Candidates ------------------------------------------------------------------

/**
 * Generator of candidate stops for this run, best first. The caller tries
 * each until one has good imagery. `visits` is the last two stops, oldest
 * first. Options:
 *   usedLandmarks  landmark name → last stop number it was visited
 */
function* candidates(visits, { usedLandmarks = new Map() } = {}) {
  const from = visits[visits.length - 1]
  const prev = visits[visits.length - 2]

  if (from && Math.random() < config.SPECIAL_PROBABILITY) yield special(from, usedLandmarks)

  if (from && Math.random() >= config.FLIGHT_PROBABILITY) {
    // A few walk attempts first, roughly the way it was already going; if
    // the way ahead is sea, a ferry. If the land there is all boring, the
    // bot gives up and flies somewhere else.
    const heading = prev && isOverland(from.leg) ? bearing(prev.lat, prev.lon, from.lat, from.lon) : null
    for (let i = 0; i < 4; i++) {
      const w = walk(from, heading) || ferry(from, heading)
      if (!w) break
      yield w
    }
  }

  while (true) yield flight()
}

/** Distance/direction summary of a leg from the last stop. */
const legFrom = (from, to) => {
  if (!from) return null
  return {
    mi: haversineMi(from.lat, from.lon, to.lat, to.lon),
    bearing: bearing(from.lat, from.lon, to.lat, to.lon),
  }
}

module.exports = {
  candidates,
  ferry,
  isOverland,
  legFrom,
  pickLeastRecent,
  walk,
}
