// Data lives on R2 in production (VITE_DATA_URL, e.g. https://data.randommap.fyi)
// and in public/data during local development (scripts/export-web.js).
const BASE = import.meta.env.VITE_DATA_URL || '/data'

const cache = new Map()
const getJSON = (path) => {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(`${BASE}/${path}`).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`)
        return r.json()
      })
    )
  }
  return cache.get(path)
}

export const LEGS = { s: 'start', w: 'walk', f: 'flight', l: 'landmark', a: 'antipode' }

/** { generatedAt, totals, stops: [{ n, lat, lon, name, cc, leg, t }] } */
export const loadJourney = async () => {
  const j = await getJSON('journey.json')
  if (!j._parsed) {
    j._parsed = j.stops.map(([n, lat, lon, name, cc, leg, t]) => ({
      n, lat, lon, name, cc, leg: LEGS[leg] || 'flight', t,
    }))
  }
  return { ...j, stops: j._parsed }
}

/**
 * Fetch journey.json again, skipping both the in-page cache and the browser's
 * HTTP cache, to pick up a new stop without a reload.
 */
export const refreshJourney = async () => {
  const r = await fetch(`${BASE}/journey.json?t=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`journey.json: HTTP ${r.status}`)
  const j = await r.json()
  // The old latest stop's file was cached before it had a "next"; drop the
  // cached stop files so they're fetched fresh.
  for (const key of cache.keys()) if (key.startsWith('stops/')) cache.delete(key)
  cache.set('journey.json', Promise.resolve(j))
  return loadJourney()
}

export const loadStop = (n) => getJSON(`stops/${n}.json`)
export const loadPassport = () => getJSON('countries.json')
export const loadWorld = () => getJSON('world.geojson')
