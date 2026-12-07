// Free, keyless context about a place: local time, daylight, weather and
// elevation (Open-Meteo) and a Wikipedia article to link.

const { count } = require('./telemetry')

// Wikimedia asks automated clients to identify themselves with contact info.
const USER_AGENT = 'RandomMapBot/1.0 (https://bsky.app/profile/randommap.fyi)'

const WEATHER = [
  [[0], '☀️', 'clear'],
  [[1], '🌤️', 'mostly clear'],
  [[2], '⛅', 'partly cloudy'],
  [[3], '☁️', 'overcast'],
  [[45, 48], '🌫️', 'fog'],
  [[51, 53, 55], '🌦️', 'drizzle'],
  [[56, 57], '🌧️', 'freezing drizzle'],
  [[61, 63], '🌧️', 'rain'],
  [[65], '🌧️', 'heavy rain'],
  [[66, 67], '🌧️', 'freezing rain'],
  [[71, 73], '🌨️', 'snow'],
  [[75], '❄️', 'heavy snow'],
  [[77], '🌨️', 'snow grains'],
  [[80, 81], '🌦️', 'showers'],
  [[82], '⛈️', 'violent showers'],
  [[85, 86], '🌨️', 'snow showers'],
  [[95], '⛈️', 'thunderstorm'],
  [[96, 99], '⛈️', 'thunderstorm with hail'],
]

const describeWeather = (code, isDay) => {
  const hit = WEATHER.find(([codes]) => codes.includes(code))
  if (!hit) return { emoji: '🌡️', text: null }
  let emoji = hit[1]
  if (!isDay && code <= 1) emoji = '🌙'
  return { emoji, text: hit[2] }
}

// Open-Meteo returns local wall-clock times without an offset, e.g.
// "2026-11-29T06:41". Parse them as if UTC so they can be compared with "now"
// shifted by the location's utc_offset_seconds.
const parseLocal = (s) => (s ? Date.parse(`${s}:00Z`) : null)

/**
 * Returns { localNow (wall-clock ms, as if UTC), tempF, weather, weatherCode, isDay,
 *           elevationFt, sunrises, sunsets } or null.
 */
const getConditions = async (lat, lon) => {
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    '&current=temperature_2m,weather_code,is_day' +
    '&daily=sunrise,sunset&temperature_unit=fahrenheit&timezone=auto&forecast_days=2'
  try {
    count('openmeteo')
    let res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
    // Open-Meteo has brief 5xx blips; one retry usually gets through.
    if (res.status >= 500) {
      await new Promise((r) => setTimeout(r, 5000))
      res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j = await res.json()
    const nowLocal = Date.now() + j.utc_offset_seconds * 1000
    return {
      localNow: nowLocal,
      tempF: j.current?.temperature_2m,
      weather: describeWeather(j.current?.weather_code, j.current?.is_day === 1),
      weatherCode: j.current?.weather_code ?? null,
      isDay: j.current?.is_day === 1,
      // Open-Meteo always reports elevation in meters.
      elevationFt: j.elevation == null ? null : j.elevation * 3.28084,
      sunrises: (j.daily?.sunrise || []).map(parseLocal).filter(Boolean),
      sunsets: (j.daily?.sunset || []).map(parseLocal).filter(Boolean),
    }
  } catch (err) {
    count('openmeteo_errors')
    console.log('Open-Meteo lookup failed:', err.message)
    return null
  }
}

// Article titles that are rarely interesting to read about.
const DULL = /\b(water supply|sanitation|road|highway|street|route|railway|station|airstrip|airfield|school|transmitter|substation|power station|census|constituency|ward|electoral)\b|^list of/i

const geosearch = async (lat, lon, limit) => {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&list=geosearch&format=json' +
    // gsradius is in meters; 10000 m (~6 mi) is the API's maximum.
    `&gscoord=${lat.toFixed(5)}%7C${lon.toFixed(5)}&gsradius=10000&gslimit=${limit}`
  count('wikipedia')
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()).query?.geosearch || []
}

const articleUrl = (pageid) => `https://en.wikipedia.org/?curid=${pageid}`

// "Baker Lake" matches "Baker Lake", "Baker Lake, Nunavut", "Baker Lake (Nunavut)".
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const isTownArticle = (title, townName) => {
  const t = fold(title)
  const n = fold(townName)
  return t === n || t.startsWith(`${n},`) || t.startsWith(`${n} (`)
}

/**
 * A Wikipedia article to link: the closest interesting article within ~6
 * miles of the point, otherwise the nearest town's own article. Returns
 * { kind: 'nearby' | 'town', title, url, distanceMi? } or null.
 */
const getArticle = async (lat, lon, town) => {
  try {
    const hit = (await geosearch(lat, lon, 10)).find((a) => !DULL.test(a.title))
    if (hit) {
      return { kind: 'nearby', title: hit.title, url: articleUrl(hit.pageid), distanceMi: hit.dist / 1609.344 }
    }
    if (town) {
      const t = (await geosearch(town.lat, town.lon, 20)).find((a) => isTownArticle(a.title, town.name))
      if (t) return { kind: 'town', title: t.title, url: articleUrl(t.pageid) }
    }
  } catch (err) {
    count('wikipedia_errors')
    console.log('Wikipedia lookup failed:', err.message)
  }
  return null
}

module.exports = { describeWeather, getArticle, getConditions }
