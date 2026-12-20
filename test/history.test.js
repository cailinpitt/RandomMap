// Runs against a throwaway database in a temp directory.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { DatabaseSync } = require('node:sqlite')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'randommap-test-'))
process.chdir(dir)

// A database from before the new columns, to check they're added.
const old = new DatabaseSync(path.join(dir, 'randommap.db'))
old.exec(`CREATE TABLE visits (
  n INTEGER PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL, location_name TEXT NOT NULL,
  remote INTEGER NOT NULL DEFAULT 0, country TEXT, country_code TEXT, continent TEXT, leg TEXT,
  leg_mi REAL, landmark TEXT, zoom INTEGER, score REAL, temp_f REAL, elevation_ft REAL,
  timestamp INTEGER NOT NULL, uri TEXT)`)
old.prepare(`INSERT INTO visits (n, lat, lon, location_name, timestamp, continent, temp_f, landmark)
  VALUES (1, 10, 20, 'Old stop', 1000, 'Africa', 50, 'Uluru')`).run()
old.close()

const history = require('../lib/history')

test('opening an old database adds the new columns', () => {
  const cols = history.open().prepare('PRAGMA table_info(visits)').all().map((c) => c.name)
  for (const c of ['weather_code', 'trip', 'revisit_of', 'post_text', 'post_links']) assert.ok(cols.includes(c), c)
  assert.equal(history.recent(1)[0].locationName, 'Old stop')
})

test('new fields round-trip', () => {
  history.addVisit({
    n: 2, lat: 10.1, lon: 20.1, locationName: 'New stop', timestamp: 2000, continent: 'Asia',
    leg: 'ferry', trip: 'nile', isDay: false, streetview: true, weatherCode: 3, revisitOf: 1,
    postText: 'Hello', postLinks: [{ start: 0, end: 5, uri: 'https://example.com' }], tempF: -5,
  })
  const v = history.recent(1)[0]
  assert.equal(v.trip, 'nile')
  assert.equal(v.isDay, false)
  assert.equal(v.streetview, true)
  assert.deepEqual(v.postLinks, [{ start: 0, end: 5, uri: 'https://example.com' }])
})

test('nearestVisit finds old stops within range, up to a stop number', () => {
  const hit = history.nearestVisit(10.05, 20.05, 25, 2)
  assert.equal(hit.visit.n, 2)
  assert.equal(history.nearestVisit(10.05, 20.05, 25, 1).visit.n, 1)
  assert.equal(history.nearestVisit(30, 20, 25, 2), null)
})

test('nearestVisit across the antimeridian', () => {
  history.addVisit({ n: 3, lat: -17, lon: 179.9, locationName: 'Fiji', timestamp: 3000 })
  assert.equal(history.nearestVisit(-17, -179.9, 25, 3).visit.n, 3)
})

test('records, continents and last uses', () => {
  const r = history.records()
  assert.equal(r.minTempF, -5)
  assert.equal(r.maxLat, 10.1)
  assert.deepEqual([...history.continentsVisited()].sort(), ['Africa', 'Asia'])
  assert.deepEqual([...history.lastUsed('landmark')], [['Uluru', 1]])
  assert.deepEqual([...history.lastUsed('trip')], [['nile', 2]])
})

test('the views reply is recorded after the stop', () => {
  const stop = () => history.recent(10).find((v) => v.n === 2)
  assert.equal(stop().viewsUri, null)
  history.setViewsUri(2, 'at://did/app.bsky.feed.post/views')
  assert.equal(stop().viewsUri, 'at://did/app.bsky.feed.post/views')
})
