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

export const loadStop = (n) => getJSON(`stops/${n}.json`)
export const loadPassport = () => getJSON('countries.json')
export const loadWorld = () => getJSON('world.geojson')
