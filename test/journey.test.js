const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../lib/config')
const trips = require('../lib/trips')
const { haversineMi } = require('../lib/geo')
const { countryAt } = require('../lib/land')
const {
  advanceTrip, candidates, ferry, nextWaypoint, pickLeastRecent, remainingMi, tripById, walk,
} = require('../lib/journey')

// Inland, coastal, high-latitude and island starting points.
const STARTS = [
  { lat: 39.1, lon: -94.6 }, // Kansas City
  { lat: -33.9, lon: 18.5 }, // Cape Town
  { lat: 78.2, lon: 15.6 }, // Svalbard, near the latitude limit
  { lat: 64.1, lon: -21.9 }, // Reykjavík
  { lat: -17.7, lon: 168.3 }, // Vanuatu
]

test('walks always land on land, within the latitude limit', () => {
  for (const from of STARTS) {
    for (let i = 0; i < 40; i++) {
      const w = walk(from)
      if (!w) continue
      assert.ok(countryAt(w.lat, w.lon), `sea at ${w.lat},${w.lon}`)
      assert.ok(Math.abs(w.lat) <= config.MAX_ABS_LAT)
      const mi = haversineMi(from.lat, from.lon, w.lat, w.lon)
      assert.ok(mi >= config.WALK_MI[0] - 1 && mi <= config.WALK_MI[1] + 1, `${mi} mi`)
    }
  }
})

test('a walk from the middle of the Pacific finds nothing', () => {
  assert.equal(walk({ lat: -40, lon: -130 }), null)
})

test('a ferry from a small island reaches land, never sea', () => {
  for (let i = 0; i < 20; i++) {
    const f = ferry({ lat: -17.7, lon: 168.3 }) // Vanuatu
    assert.ok(f, 'no ferry found')
    assert.equal(f.leg, 'ferry')
    assert.ok(countryAt(f.lat, f.lon))
    assert.ok(haversineMi(-17.7, 168.3, f.lat, f.lon) <= config.FERRY_MAX_MI + 5)
  }
})

test('no ferry from the middle of the Pacific', () => {
  assert.equal(ferry({ lat: -40, lon: -130 }), null)
})

test('pickLeastRecent prefers never-used items, then the oldest', () => {
  const items = ['a', 'b', 'c']
  for (let i = 0; i < 20; i++) assert.equal(pickLeastRecent(items, (x) => x, new Map([['a', 5], ['b', 9]])), 'c')
  assert.equal(pickLeastRecent(items, (x) => x, new Map([['a', 5], ['b', 9], ['c', 2]])), 'c')
  assert.equal(pickLeastRecent(items, (x) => x, new Map([['a', 1], ['b', 9], ['c', 2]])), 'a')
})

test('every trip waypoint is on land, close enough to the next to walk between', () => {
  const ids = new Set()
  for (const t of trips) {
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`)
    ids.add(t.id)
    t.waypoints.forEach(([lat, lon], i) => assert.ok(countryAt(lat, lon), `${t.id} waypoint ${i} is at sea`))
    for (let i = 1; i < t.waypoints.length; i++) {
      const [a, b] = [t.waypoints[i - 1], t.waypoints[i]]
      const mi = haversineMi(a[0], a[1], b[0], b[1])
      assert.ok(mi < 900, `${t.id} waypoints ${i - 1}→${i} are ${Math.round(mi)} mi apart`)
    }
  }
})

test('trip waypoints advance when reached or passed', () => {
  const nile = tripById('nile')
  const [jinja, juba, malakal] = nile.waypoints
  // At Jinja, heading for Juba.
  assert.equal(nextWaypoint(nile, 1, jinja[0], jinja[1]), 1)
  // Within reach of Juba: on to Malakal.
  assert.equal(nextWaypoint(nile, 1, juba[0] + 0.3, juba[1]), 2)
  // Already past Malakal toward Khartoum.
  assert.equal(nextWaypoint(nile, 1, malakal[0] + 2, malakal[1] + 0.5), 3)
  // At the end.
  const end = nile.waypoints.at(-1)
  assert.equal(nextWaypoint(nile, 5, end[0], end[1]), nile.waypoints.length)
  assert.ok(remainingMi(nile, 1, jinja[0], jinja[1]) > 2000)
})

test('advanceTrip: start, continue, end and abandon', () => {
  const nile = tripById('nile')
  const [jinja] = nile.waypoints
  const start = advanceTrip(null, { lat: jinja[0], lon: jinja[1], leg: 'flight', trip: 'nile', tripStart: true }, 100)
  assert.equal(start.event, 'start')
  assert.deepEqual(start.state, { id: 'nile', wp: 1, startN: 100 })

  const juba = nile.waypoints[1]
  const mid = advanceTrip(start.state, { lat: juba[0], lon: juba[1], leg: 'walk', trip: 'nile' }, 110)
  assert.equal(mid.event, 'continue')
  assert.equal(mid.stopOfTrip, 11)
  assert.equal(mid.state.wp, 2)

  const end = nile.waypoints.at(-1)
  const done = advanceTrip({ ...mid.state, wp: nile.waypoints.length - 1 }, { lat: end[0], lon: end[1], leg: 'walk', trip: 'nile' }, 140)
  assert.equal(done.event, 'end')
  assert.equal(done.state, null)

  const gone = advanceTrip(mid.state, { lat: 0, lon: 0, leg: 'flight' }, 111)
  assert.equal(gone.event, 'abandon')
  assert.equal(gone.state, null)

  assert.deepEqual(advanceTrip(null, { lat: 0, lon: 0, leg: 'walk' }, 5), { state: null, event: null })
})

test('on a trip, candidates walk the route toward the next waypoint', () => {
  const nile = tripById('nile')
  const [jinja, juba] = nile.waypoints
  const from = { n: 100, lat: jinja[0], lon: jinja[1], leg: 'flight' }
  const gen = candidates([from], { trip: { id: 'nile', wp: 1, startN: 100 } })
  for (let i = 0; i < 6; i++) {
    const c = gen.next().value
    assert.equal(c.trip, 'nile')
    assert.ok(['walk', 'ferry'].includes(c.leg))
    // Closer to Juba than where it started.
    assert.ok(haversineMi(c.lat, c.lon, juba[0], juba[1]) < haversineMi(jinja[0], jinja[1], juba[0], juba[1]))
  }
  // Then it gives up and flies.
  assert.equal(gen.next().value.leg, 'flight')
})

test('a trip that has gone on too long is dropped', () => {
  const from = { n: 100 + config.TRIP_MAX_STOPS, lat: 15.5, lon: 32.56, leg: 'walk' }
  const gen = candidates([from], { trip: { id: 'nile', wp: 3, startN: 100 } })
  for (let i = 0; i < 10; i++) assert.notEqual(gen.next().value.trip, 'nile')
})
