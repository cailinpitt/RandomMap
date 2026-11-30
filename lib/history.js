// Full, append-only log of every stop (visits.jsonl, one JSON object per line,
// oldest first). Replaces the 8-entry location_history.json.

const fs = require('fs-extra')
const config = require('./config')
const { countryAt } = require('./land')

const readLines = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))

/** Seed visits.jsonl from the old 8-entry history file, if that's all we have. */
const migrateLegacy = () => {
  if (fs.existsSync(config.VISITS_FILE) || !fs.existsSync(config.LEGACY_HISTORY_FILE)) return
  const legacy = JSON.parse(fs.readFileSync(config.LEGACY_HISTORY_FILE, 'utf8'))
  const visits = legacy
    .slice()
    .reverse() // legacy file is newest-first
    .map((v, i) => {
      const country = countryAt(v.lat, v.lon)
      return {
        n: i + 1,
        lat: v.lat,
        lon: v.lon,
        locationName: cleanLegacyName(v.locationName),
        country: country?.name ?? null,
        countryCode: country?.iso2 ?? null,
        continent: country?.continent ?? null,
        timestamp: v.timestamp,
      }
    })
  writeAll(visits)
  console.log(`Migrated ${visits.length} stops from ${config.LEGACY_HISTORY_FILE}`)
}

// Old posts said "Somewhere remote in X" (and sometimes "Somewhere near
// Somewhere remote in X"); normalise to the current "Remote X" label.
const cleanLegacyName = (name) => {
  if (!name) return 'Unknown location'
  const m = name.match(/^(?:Somewhere near )?Somewhere remote in (.+)$/)
  return m ? `Remote ${m[1]}` : name
}

const loadVisits = () => {
  migrateLegacy()
  if (!fs.existsSync(config.VISITS_FILE)) return []
  return readLines(config.VISITS_FILE)
}

const appendVisit = (visit) => {
  fs.appendFileSync(config.VISITS_FILE, JSON.stringify(visit) + '\n')
}

const writeAll = (visits) => {
  fs.writeFileSync(config.VISITS_FILE, visits.map((v) => JSON.stringify(v)).join('\n') + '\n')
}

/** Most recent `n` visits, newest first. */
const recent = (visits, n) => visits.slice(-n).reverse()

const countriesVisited = (visits) =>
  new Set(visits.map((v) => v.countryCode || v.country).filter(Boolean))

module.exports = {
  appendVisit,
  cleanLegacyName,
  countriesVisited,
  loadVisits,
  recent,
  writeAll,
}
