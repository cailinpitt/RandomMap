// Stop history and small bits of run state, in SQLite (Node's built-in
// node:sqlite, so no extra dependency).

const fs = require('fs-extra')
const { DatabaseSync } = require('node:sqlite')
const config = require('./config')
const { countryAt } = require('./land')
const { haversineMi } = require('./geo')
const { passportState } = require('./states')

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS visits (
    n             INTEGER PRIMARY KEY,   -- stop number, 1-based
    lat           REAL NOT NULL,
    lon           REAL NOT NULL,
    location_name TEXT NOT NULL,
    remote        INTEGER NOT NULL DEFAULT 0,
    country       TEXT,
    country_code  TEXT,
    continent     TEXT,
    leg           TEXT,                  -- how we got here: start | walk | ferry | flight | landmark | antipode
    leg_mi        REAL,
    landmark      TEXT,
    zoom          INTEGER,
    score         REAL,                  -- image detail (entropy)
    temp_f        REAL,
    elevation_ft  REAL,
    timestamp     INTEGER NOT NULL,      -- ms since epoch
    uri           TEXT
    -- More columns are added by COLUMNS below.
  );
  CREATE INDEX IF NOT EXISTS visits_timestamp ON visits (timestamp);

  -- Website media archive (scripts/sync-media.js): each stop's posted images
  -- and reply videos, copied from Bluesky into the randommap-data R2 bucket.
  -- Paths are relative to the bucket root (https://data.randommap.fyi/<path>).
  CREATE TABLE IF NOT EXISTS media (
    n         INTEGER NOT NULL,          -- stop number
    kind      TEXT NOT NULL,             -- satellite | hybrid | locator | street | zoom | thennow
    idx       INTEGER NOT NULL,          -- display order within the stop
    source    TEXT,                      -- post or reply uri it came from
    alt       TEXT,
    caption   TEXT,                      -- reply text, for videos
    w         INTEGER,
    h         INTEGER,
    original  TEXT,                      -- as posted (png/jpg/mp4)
    full      TEXT,                      -- web version (webp; mp4 for videos)
    thumb     TEXT,                      -- small webp (poster frame for videos)
    t         INTEGER,                   -- when posted, ms
    PRIMARY KEY (n, kind, idx)
  );
  -- Stops whose post images have been archived (status: done | missing).
  CREATE TABLE IF NOT EXISTS media_sync (
    n      INTEGER PRIMARY KEY,
    status TEXT NOT NULL,
    at     INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL                  -- JSON
  );
`

// Columns added after the first schema. Each is added to an existing
// database the first time it's opened; older stops leave them NULL.
const COLUMNS = [
  ['weather_code', 'INTEGER'], // WMO code from Open-Meteo
  ['is_day', 'INTEGER'],
  ['local_time', 'TEXT'], // wall clock at the stop, "2026-12-06T14:05"
  ['article_title', 'TEXT'], // the Wikipedia article the post linked
  ['article_url', 'TEXT'],
  ['streetview', 'INTEGER'], // whether the post had a Street View photo
  ['trip', 'TEXT'], // id of the themed trip this stop was part of (lib/trips.js)
  ['revisit_of', 'INTEGER'], // the earlier stop this one came back near
  ['post_text', 'TEXT'], // the post as published
  ['post_links', 'TEXT'], // JSON [{ start, end, uri }]: link facets, UTF-8 byte offsets
  ['views_uri', 'TEXT'], // the reply holding the images after the satellite one
]

// JS field ↔ column
const FIELDS = {
  n: 'n',
  lat: 'lat',
  lon: 'lon',
  locationName: 'location_name',
  remote: 'remote',
  country: 'country',
  countryCode: 'country_code',
  continent: 'continent',
  leg: 'leg',
  legMi: 'leg_mi',
  landmark: 'landmark',
  zoom: 'zoom',
  score: 'score',
  tempF: 'temp_f',
  elevationFt: 'elevation_ft',
  timestamp: 'timestamp',
  uri: 'uri',
  weatherCode: 'weather_code',
  isDay: 'is_day',
  localTime: 'local_time',
  articleTitle: 'article_title',
  articleUrl: 'article_url',
  streetview: 'streetview',
  trip: 'trip',
  revisitOf: 'revisit_of',
  postText: 'post_text',
  postLinks: 'post_links',
  viewsUri: 'views_uri',
}

const BOOLS = ['remote', 'isDay', 'streetview']

const fromRow = (row) => {
  if (!row) return null
  const v = {}
  for (const [field, col] of Object.entries(FIELDS)) v[field] = row[col]
  v.remote = !!v.remote
  for (const f of ['isDay', 'streetview']) if (v[f] != null) v[f] = !!v[f]
  v.postLinks = v.postLinks ? JSON.parse(v.postLinks) : null
  return v
}

const toParams = (v) => {
  const p = {}
  for (const [field, col] of Object.entries(FIELDS)) p[col] = v[field] ?? null
  for (const f of BOOLS) if (p[FIELDS[f]] != null) p[FIELDS[f]] = p[FIELDS[f]] ? 1 : 0
  p.remote = v.remote ? 1 : 0
  if (Array.isArray(v.postLinks)) p.post_links = JSON.stringify(v.postLinks)
  return p
}

let db = null

const open = () => {
  if (db) return db
  db = new DatabaseSync(config.DB_FILE)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  const have = new Set(db.prepare('PRAGMA table_info(visits)').all().map((c) => c.name))
  for (const [col, type] of COLUMNS) {
    if (!have.has(col)) db.exec(`ALTER TABLE visits ADD COLUMN ${col} ${type}`)
  }
  importLegacy()
  return db
}

const INSERT = `INSERT INTO visits (${Object.values(FIELDS).join(', ')})
  VALUES (${Object.values(FIELDS).map((c) => `:${c}`).join(', ')})`

const transaction = (fn) => {
  open().exec('BEGIN')
  try {
    fn()
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

/** Replace the whole history (used by populate_history.js). */
const replaceAll = (visits) => {
  transaction(() => {
    db.exec('DELETE FROM visits')
    const stmt = db.prepare(INSERT)
    for (const v of visits) stmt.run(toParams(v))
  })
}

// Old pre-SQLite formats: visits.jsonl (full log) or location_history.json
// (last 8 stops). Imported once into an empty database.
const LEGACY_JSONL = './visits.jsonl'

const cleanLegacyName = (name) => {
  if (!name) return 'Unknown location'
  const m = name.match(/^(?:Somewhere near )?Somewhere remote in (.+)$/)
  return m ? `Remote ${m[1]}` : name
}

const importLegacy = () => {
  if (db.prepare('SELECT COUNT(*) AS c FROM visits').get().c > 0) return

  let visits = null
  if (fs.existsSync(LEGACY_JSONL)) {
    visits = fs
      .readFileSync(LEGACY_JSONL, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l))
  } else if (fs.existsSync(config.LEGACY_HISTORY_FILE)) {
    visits = JSON.parse(fs.readFileSync(config.LEGACY_HISTORY_FILE, 'utf8'))
      .reverse() // newest-first in that file
      .map((v, i) => {
        const country = countryAt(v.lat, v.lon)
        return {
          n: i + 1,
          lat: v.lat,
          lon: v.lon,
          locationName: cleanLegacyName(v.locationName),
          country: country?.name,
          countryCode: country?.iso2,
          continent: country?.continent,
          timestamp: v.timestamp,
        }
      })
  }
  if (!visits?.length) return
  replaceAll(visits)
  console.log(`Imported ${visits.length} stops into ${config.DB_FILE}`)
}

// --- Queries -----------------------------------------------------------------

const addVisit = (v) => open().prepare(INSERT).run(toParams(v))

/** Record the reply holding stop `n`'s other images, once it's posted. */
const setViewsUri = (n, uri) => open().prepare('UPDATE visits SET views_uri = ? WHERE n = ?').run(uri, n)

const visitCount = () => open().prepare('SELECT COUNT(*) AS c FROM visits').get().c

/** Most recent `n` visits, newest first. */
const recent = (n) =>
  open().prepare('SELECT * FROM visits ORDER BY n DESC LIMIT ?').all(n).map(fromRow)

/** Visits at or after `ts`, oldest first. */
const visitsSince = (ts) =>
  open().prepare('SELECT * FROM visits WHERE timestamp >= ? ORDER BY n').all(ts).map(fromRow)

/** Set of countries (ISO code, else name) visited before `ts` (default: ever). */
const countriesVisited = (beforeTs = Number.MAX_SAFE_INTEGER) =>
  new Set(
    open()
      .prepare(
        `SELECT DISTINCT COALESCE(country_code, country) AS k FROM visits
         WHERE timestamp < ? AND COALESCE(country_code, country) IS NOT NULL`
      )
      .all(beforeTs)
      .map((r) => r.k)
  )

/** Set of US states (postal codes) visited before `ts` (default: ever). */
const statesVisited = (beforeTs = Number.MAX_SAFE_INTEGER) =>
  new Set(
    open()
      .prepare(`SELECT lat, lon FROM visits WHERE country_code = 'US' AND timestamp < ?`)
      .all(beforeTs)
      .map((r) => passportState(r.lat, r.lon, 'US')?.postal)
      .filter(Boolean)
  )

/** Set of continents visited (ever), not counting the open ocean. */
const continentsVisited = () =>
  new Set(
    open()
      .prepare('SELECT DISTINCT continent FROM visits WHERE continent IS NOT NULL')
      .all()
      .map((r) => r.continent)
      .filter((c) => c !== 'Seven seas (open ocean)')
  )

/** Map of value → the last stop number it was used at, e.g. landmark names or trip ids. */
const lastUsed = (column) => {
  if (!['landmark', 'trip'].includes(column)) throw new Error(`lastUsed: bad column ${column}`)
  return new Map(
    open()
      .prepare(`SELECT ${column} AS k, MAX(n) AS n FROM visits WHERE ${column} IS NOT NULL GROUP BY ${column}`)
      .all()
      .map((r) => [r.k, r.n])
  )
}

/** All-time extremes so far: { maxLat, minLat, maxElevationFt, minTempF, maxTempF }. */
const records = () =>
  open()
    .prepare(
      `SELECT MAX(lat) AS maxLat, MIN(lat) AS minLat, MAX(elevation_ft) AS maxElevationFt,
              MIN(temp_f) AS minTempF, MAX(temp_f) AS maxTempF FROM visits`
    )
    .get()

/**
 * The closest stop within `maxMi` of a point, among stops numbered `maxN` or
 * lower, as { visit, mi }, or null.
 */
const nearestVisit = (lat, lon, maxMi, maxN) => {
  // A box around the point narrows it down; distances are checked exactly.
  const dLat = maxMi / 69
  const dLon = maxMi / (69 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)))
  const rows = open()
    .prepare('SELECT * FROM visits WHERE n <= ? AND lat BETWEEN ? AND ? ORDER BY n')
    .all(maxN, lat - dLat, lat + dLat)
  let best = null
  for (const row of rows) {
    // Longitude is checked here so the box can wrap around ±180°.
    let dl = Math.abs(row.lon - lon)
    if (dl > 180) dl = 360 - dl
    if (dl > dLon) continue
    const mi = haversineMi(lat, lon, row.lat, row.lon)
    if (mi <= maxMi && (!best || mi < best.mi)) best = { visit: fromRow(row), mi }
  }
  return best
}

/** An archived image of a stop (scripts/sync-media.js): its media row, or null. */
const archivedMedia = (n, kind) =>
  open().prepare('SELECT * FROM media WHERE n = ? AND kind = ? ORDER BY idx LIMIT 1').get(n, kind) || null

// --- Key/value state ---------------------------------------------------------

const getState = (key, fallback = null) => {
  const row = open().prepare('SELECT value FROM state WHERE key = ?').get(key)
  return row ? JSON.parse(row.value) : fallback
}

const setState = (key, value) =>
  open()
    .prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value))

module.exports = {
  open,
  addVisit,
  archivedMedia,
  cleanLegacyName,
  continentsVisited,
  countriesVisited,
  lastUsed,
  nearestVisit,
  records,
  getState,
  recent,
  replaceAll,
  setState,
  setViewsUri,
  statesVisited,
  visitCount,
  visitsSince,
}
