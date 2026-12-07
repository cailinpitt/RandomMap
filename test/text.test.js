const test = require('node:test')
const assert = require('node:assert/strict')
const { buildPost, describePlace, graphemes } = require('../lib/text')

// The text a link facet covers, decoded from its UTF-8 byte range.
const linkText = (text, facet) =>
  Buffer.from(text, 'utf8').subarray(facet.index.byteStart, facet.index.byteEnd).toString('utf8')

const conditions = {
  localNow: Date.parse('2026-12-06T14:05:00Z'),
  tempF: -12.4,
  weather: { emoji: '🌨️', text: 'snow' },
  isDay: true,
  elevationFt: 4321,
  sunrises: [],
  sunsets: [Date.parse('2026-12-06T16:00:00Z')],
}

const base = {
  place: { title: 'Somewhere 12 mi NW of Zürich, Switzerland', label: 'Zürich, Switzerland', remote: false, nearestLine: null },
  stop: { lat: 47.4567891, lon: 8.4567891, leg: 'walk' },
  countryCode: 'CH',
  continent: 'Europe',
  conditions,
  article: { kind: 'nearby', title: 'Ōtake–Château d’Œx (片仮名)', url: 'https://en.wikipedia.org/?curid=1', distanceMi: 2.3 },
  leg: { mi: 123.4, bearing: 300 },
  from: { locationName: 'Bern, Switzerland' },
  milestones: [],
}

test('link facets cover exactly the linked text, with emoji and accents before them', () => {
  const { text, facets } = buildPost(base)
  assert.equal(facets.length, 2)
  assert.equal(linkText(text, facets[0]), '47.45679, 8.45679')
  assert.equal(linkText(text, facets[1]), base.article.title)
})

test('posts that would run long are trimmed to 300 graphemes, keeping the headline and coordinates', () => {
  const long = {
    ...base,
    place: { ...base.place, nearestLine: '🏘️ Nearest town: ' + 'Llanfairpwllgwyngyll'.repeat(3) },
    milestones: ['🆕 First visit to Switzerland!', '🌐 First time in Europe!', '🥶 Coldest stop yet: −12°F'],
    revisit: { visit: { n: 1234, timestamp: Date.parse('2026-03-01T00:00:00Z') }, mi: 12 },
    trip: { event: 'continue', route: { name: 'Along the Danube', end: 'the Black Sea' }, stopOfTrip: 4, remainingMi: 900 },
  }
  const { text, facets } = buildPost(long)
  assert.ok(graphemes(text) <= 300, `${graphemes(text)} graphemes`)
  assert.ok(text.startsWith(base.place.title))
  assert.ok(text.includes('47.45679, 8.45679'))
  for (const f of facets) assert.ok(['47.45679, 8.45679', base.article.title, 'stop #1,234'].includes(linkText(text, f)))
  // Milestones outrank the weather and the flavor emoji.
  assert.ok(text.includes('First visit to Switzerland'))
})

test('ferry, trip and revisit lines', () => {
  const { text } = buildPost({
    ...base,
    stop: { ...base.stop, leg: 'ferry' },
    trip: { event: 'start', route: { name: 'Along the Danube', end: 'the Black Sea' }, remainingMi: 1500 },
    revisit: { visit: { n: 1234, timestamp: Date.parse('2026-03-15T00:00:00Z') }, mi: 3.25 },
  })
  assert.match(text, /⛴️ Took a ferry 123 mi NW from the last stop \(near Bern, Switzerland\)/)
  assert.match(text, /🗺️ New trip: Along the Danube, 1,500 mi to the Black Sea/)
  assert.match(text, /📍 Back near stop #1,234 from March 2026 \(3\.3 mi away\)/)
})

test('the revisit line links the old stop to its page', () => {
  const { text, facets } = buildPost({
    ...base,
    revisit: { visit: { n: 1234, timestamp: Date.parse('2026-03-15T00:00:00Z') }, mi: 3.25 },
  })
  const link = facets.find((f) => f.features[0].uri === 'https://randommap.fyi/stop/1234')
  assert.ok(link, 'no link to the stop')
  assert.equal(linkText(text, link), 'stop #1,234')
})

const town = (over) => ({
  name: 'Kovel', label: 'Kovel, Ukraine', listLabel: 'Kovel, Ukraine', countryCode: 'UA',
  mi: 12, bearingFromTown: 315, ...over,
})
const ukraine = { name: 'Ukraine', iso2: 'UA', continent: 'Europe' }

test('describePlace: near a town', () => {
  const p = describePlace(ukraine, town(), 'Europe')
  assert.equal(p.title, 'Somewhere 12 mi NW of Kovel, Ukraine')
  assert.equal(p.remote, false)
})

test('describePlace: in a town', () => {
  assert.equal(describePlace(ukraine, town({ mi: 0.4 }), 'Europe').title, 'Somewhere in Kovel, Ukraine')
})

test('describePlace: just over a border from the nearest town', () => {
  const poland = { name: 'Poland', iso2: 'PL', continent: 'Europe' }
  assert.equal(describePlace(poland, town(), 'Europe').title, 'Somewhere in Poland, 12 mi NW of Kovel, Ukraine')
})

test('describePlace: remote, pointing back at the nearest town', () => {
  const p = describePlace(ukraine, town({ mi: 55, bearingFromTown: 90 }), 'Europe')
  assert.equal(p.title, 'Somewhere remote in Ukraine')
  assert.equal(p.label, 'Remote Ukraine')
  assert.equal(p.remote, true)
  assert.equal(p.nearestLine, '🏘️ Nearest town: Kovel, Ukraine (55 mi W)')
})

test('describePlace: open ocean', () => {
  const p = describePlace(null, null, 'Seven seas (open ocean)')
  assert.equal(p.title, 'Somewhere remote in the middle of the ocean')
  assert.equal(p.label, 'Middle of the ocean')
})
