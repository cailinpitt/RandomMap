// Decides where the bot goes next. Instead of jumping to a random spot every
// hour, it travels: most stops are 50–280 miles on from the last one,
// roughly continuing the same heading; sometimes it takes a flight somewhere
// new; very rarely it visits a landmark or the antipode of the last stop.

const config = require('./config')
const landmarks = require('./landmarks')
const { antipode, bearing, destination, haversineMi } = require('./geo')
const { countryAt, randomFeaturePoint, randomLandPoint } = require('./land')

const randIn = ([a, b]) => a + Math.random() * (b - a)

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
 * A walk from `from`: a random distance, heading roughly the way we were
 * already going, landing on land. Returns null if every direction tried is sea.
 */
const walk = (from, prev) => {
  const baseHeading =
    prev && from.leg === 'walk'
      ? bearing(prev.lat, prev.lon, from.lat, from.lon)
      : Math.random() * 360
  // Fan out from the preferred heading, alternating left and right.
  for (let i = 0; i < 16; i++) {
    const spread = (i === 0 ? 0 : Math.ceil(i / 2) * 22.5) * (i % 2 ? 1 : -1)
    const jitter = (Math.random() - 0.5) * 40
    const heading = baseHeading + spread + jitter
    const p = destination(from.lat, from.lon, heading, randIn(config.WALK_MI))
    if (Math.abs(p.lat) > config.MAX_ABS_LAT) continue
    const country = countryAt(p.lat, p.lon)
    if (country) return { ...p, country, leg: 'walk' }
  }
  return null
}

/**
 * Generator of candidate stops for this run, best first. The caller tries
 * each until one has good imagery. `visits` is the last two stops, oldest
 * first. `usedLandmarks` maps landmark name → last stop number it was visited.
 */
function* candidates(visits, { usedLandmarks = new Map() } = {}) {
  const from = visits[visits.length - 1]
  const prev = visits[visits.length - 2]

  if (from && Math.random() < config.SPECIAL_PROBABILITY) yield special(from, usedLandmarks)

  if (from && Math.random() >= config.FLIGHT_PROBABILITY) {
    // A few walk attempts first; if the land there is all boring (or sea),
    // the bot gives up and flies somewhere else.
    for (let i = 0; i < 4; i++) {
      const w = walk(from, prev)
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

module.exports = { candidates, legFrom, pickLeastRecent }
