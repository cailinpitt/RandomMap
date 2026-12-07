// Decides where the bot goes next. Instead of jumping to a random spot every
// hour, it travels: most stops are 50–280 miles on from the last one,
// roughly continuing the same heading; when the way ahead is all sea it takes
// a ferry to the nearest land; sometimes it takes a flight somewhere new
// (now and then to the start of a themed trip, lib/trips.js); very rarely it
// visits a landmark or the antipode of the last stop.

const config = require('./config')
const landmarks = require('./landmarks')
const trips = require('./trips')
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
 * A walk from `from` heading roughly `heading` (random if null), `range`
 * miles, landing on land. Fans out from the heading, alternating left and
 * right. Returns null if every direction tried is sea.
 */
const walk = (from, heading = null, { range = config.WALK_MI, jitter = 40, maxMi = Infinity } = {}) => {
  const base = heading ?? Math.random() * 360
  for (let i = 0; i < 16; i++) {
    const spread = (i === 0 ? 0 : Math.ceil(i / 2) * 22.5) * (i % 2 ? 1 : -1)
    const h = base + spread + (Math.random() - 0.5) * jitter
    const p = destination(from.lat, from.lon, h, Math.min(randIn(range), maxMi))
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

// --- Trips ---------------------------------------------------------------------

const tripById = (id) => trips.find((t) => t.id === id) || null

const toPoint = ([lat, lon]) => ({ lat, lon })

/**
 * The index of the waypoint to head for from (lat, lon), starting at `wp`.
 * Skips waypoints already reached, and ones already passed: if we're closer
 * to a later waypoint (up to 3 ahead) than the waypoint before it is, we're
 * already on that stretch. Returns waypoints.length once the end is reached.
 */
const nextWaypoint = (route, wp, lat, lon) => {
  const pts = route.waypoints.map(toPoint)
  const d = (a, b) => haversineMi(a.lat, a.lon, b.lat, b.lon)
  const here = { lat, lon }
  let i = wp
  let moved = true
  while (moved && i < pts.length) {
    moved = false
    const reach = i === pts.length - 1 ? config.TRIP_ARRIVE_MI : config.TRIP_WAYPOINT_MI
    if (d(here, pts[i]) <= reach) {
      i++
      moved = true
      continue
    }
    for (let k = Math.min(pts.length - 1, i + 3); k > i; k--) {
      if (d(here, pts[k]) < d(pts[k - 1], pts[k])) {
        i = k
        moved = true
        break
      }
    }
  }
  return i
}

/** Miles left along the route from (lat, lon), heading for waypoint `wp`. */
const remainingMi = (route, wp, lat, lon) => {
  const pts = route.waypoints.map(toPoint)
  if (wp >= pts.length) return 0
  let mi = haversineMi(lat, lon, pts[wp].lat, pts[wp].lon)
  for (let i = wp + 1; i < pts.length; i++) mi += haversineMi(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon)
  return mi
}

/** Whether `trip` (run state) is still on, as of the stop after `from`. */
const tripActive = (trip, from) =>
  !!(trip && tripById(trip.id) && from && from.n - trip.startN + 1 < config.TRIP_MAX_STOPS)

/** A walk (or ferry) toward the trip's next waypoint. */
const tripLeg = (from, trip) => {
  const route = tripById(trip.id)
  const wp = Math.min(nextWaypoint(route, trip.wp, from.lat, from.lon), route.waypoints.length - 1)
  const target = toPoint(route.waypoints[wp])
  const heading = bearing(from.lat, from.lon, target.lat, target.lon)
  // Don't overshoot the end of the route.
  const last = wp === route.waypoints.length - 1
  const maxMi = last ? Math.max(5, haversineMi(from.lat, from.lon, target.lat, target.lon) - 10) : Infinity
  const leg = walk(from, heading, { range: config.TRIP_WALK_MI, jitter: 30, maxMi }) || ferry(from, heading)
  return leg && { ...leg, trip: trip.id }
}

/** A flight to the start of the trip done least recently, or null. */
const tripStart = (usedTrips) => {
  const route = pickLeastRecent(trips, (t) => t.id, usedTrips)
  const start = toPoint(route.waypoints[0])
  // Land a few miles from the first waypoint, so it isn't the same spot each time.
  for (let i = 0; i < 20; i++) {
    const p = destination(start.lat, start.lon, Math.random() * 360, Math.random() * 6)
    const country = countryAt(p.lat, p.lon)
    if (country) return { ...p, country, leg: 'flight', trip: route.id, tripStart: true }
  }
  return null
}

/**
 * What a chosen stop does to the trip in progress. `trip` is the run state
 * before this stop ({ id, wp, startN } or null). Returns
 *   { state, event, route, stopOfTrip, remainingMi }
 * where `state` is the run state to save (null when no trip is on) and
 * `event` is 'start' | 'continue' | 'end' | 'abandon' | null.
 */
const advanceTrip = (trip, stop, n) => {
  if (stop.tripStart) {
    const route = tripById(stop.trip)
    const wp = nextWaypoint(route, 1, stop.lat, stop.lon)
    return {
      state: { id: route.id, wp, startN: n },
      event: 'start',
      route,
      stopOfTrip: 1,
      remainingMi: remainingMi(route, wp, stop.lat, stop.lon),
    }
  }
  if (!trip) return { state: null, event: null }
  const route = tripById(trip.id)
  if (!route || stop.trip !== trip.id) return { state: null, event: 'abandon', route }
  const wp = nextWaypoint(route, trip.wp, stop.lat, stop.lon)
  const stopOfTrip = n - trip.startN + 1
  if (wp >= route.waypoints.length) return { state: null, event: 'end', route, stopOfTrip, remainingMi: 0 }
  return {
    state: { ...trip, wp },
    event: 'continue',
    route,
    stopOfTrip,
    remainingMi: remainingMi(route, wp, stop.lat, stop.lon),
  }
}

// --- Candidates ------------------------------------------------------------------

/**
 * Generator of candidate stops for this run, best first. The caller tries
 * each until one has good imagery. `visits` is the last two stops, oldest
 * first. Options:
 *   trip           the trip in progress (run state), or null
 *   usedLandmarks  landmark name → last stop number it was visited
 *   usedTrips      trip id → last stop number it was on
 */
function* candidates(visits, { trip = null, usedLandmarks = new Map(), usedTrips = new Map() } = {}) {
  const from = visits[visits.length - 1]
  const prev = visits[visits.length - 2]

  if (tripActive(trip, from)) {
    // On a trip: keep walking the route. Only if every try is too plain to
    // post does it give up and fly off (which ends the trip).
    for (let i = 0; i < 6; i++) {
      const leg = tripLeg(from, trip)
      if (!leg) break
      yield leg
    }
  } else {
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

    if (from && Math.random() < config.TRIP_PROBABILITY) {
      for (let i = 0; i < 2; i++) {
        const t = tripStart(usedTrips)
        if (t) yield t
      }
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
  advanceTrip,
  candidates,
  ferry,
  isOverland,
  legFrom,
  nextWaypoint,
  pickLeastRecent,
  remainingMi,
  tripById,
  walk,
}
