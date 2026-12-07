// Weekly recap post: a collage of the week's most interesting images and a
// map of the route, with stats.

const path = require('path')
const fs = require('fs-extra')
const sharp = require('sharp')
const config = require('./config')
const { fetchMap } = require('./google')
const { fitView, haversineMi } = require('./geo')
const { isOverland } = require('./journey')
const { countriesVisited, getState, setState, statesVisited, visitsSince } = require('./history')
const { passportState } = require('./states')
const { distanceText, flag, graphemes, num, plural, toRichText } = require('./text')

const WEEK_MS = 7 * 24 * 3600e3

// ISO-ish week key for the Pi's local time, e.g. "2026-W48".
const weekKey = (d = new Date()) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((t - yearStart) / 86400000 + 1) / 7)
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

const recapDue = () => {
  const now = new Date()
  if (now.getDay() !== config.RECAP_DAY || now.getHours() < config.RECAP_HOUR) return false
  return getState('recapLastWeek') !== weekKey(now)
}

const markRecapDone = () => setState('recapLastWeek', weekKey())

// --- Thumbnails ----------------------------------------------------------------

const saveThumb = async (n, buffer) => {
  fs.ensureDirSync(config.THUMB_DIR)
  await sharp(buffer).resize(427, 427).jpeg({ quality: 82 }).toFile(path.join(config.THUMB_DIR, `${n}.jpg`))
}

const pruneThumbs = () => {
  if (!fs.existsSync(config.THUMB_DIR)) return
  const cutoff = Date.now() - config.THUMB_KEEP_DAYS * 24 * 3600e3
  for (const f of fs.readdirSync(config.THUMB_DIR)) {
    const p = path.join(config.THUMB_DIR, f)
    if (fs.statSync(p).mtimeMs < cutoff) fs.removeSync(p)
  }
}

// --- Images ------------------------------------------------------------------

const buildCollage = async (week) => {
  // Most interesting first, at most two per country so it isn't all one place.
  const perCountry = {}
  const picks = week
    .filter((v) => v.score != null && fs.existsSync(path.join(config.THUMB_DIR, `${v.n}.jpg`)))
    .sort((a, b) => b.score - a.score)
    .filter((v) => {
      const k = v.countryCode || v.country
      perCountry[k] = (perCountry[k] || 0) + 1
      return perCountry[k] <= 2
    })
    .slice(0, 9)
  if (picks.length < 4) return null

  const cols = picks.length >= 9 ? 3 : 2
  const tiles = picks.slice(0, cols * cols)
  const cell = 427
  const gap = 4
  const size = cols * cell + (cols - 1) * gap
  const buffer = await sharp({ create: { width: size, height: size, channels: 3, background: '#111' } })
    .composite(
      tiles.map((v, i) => ({
        input: path.join(config.THUMB_DIR, `${v.n}.jpg`),
        left: (i % cols) * (cell + gap),
        top: Math.floor(i / cols) * (cell + gap),
      }))
    )
    .jpeg({ quality: 85 })
    .toBuffer()
  return {
    buffer,
    width: size,
    height: size,
    alt: `Collage of satellite images from this week: ${tiles.map((v) => v.locationName).join('; ')}`,
  }
}

const buildRouteMap = async (week) => {
  const view = fitView(week, 640, 640, { padding: 0.85, maxZoom: 7, topInset: 40 })
  // At zoom 1 the whole world is 512px; a wider/taller request just repeats
  // it sideways and pads with black above and below.
  const side = view.zoom === 1 ? 512 : 640
  const pt = (v) => `${v.lat.toFixed(2)},${v.lon.toFixed(2)}`
  const extra = []
  let run = [week[0]]
  const flush = () => {
    if (run.length > 1) extra.push(`path=color:0xd62828cc%7Cweight:4%7C${run.map(pt).join('%7C')}`)
  }
  for (let i = 1; i < week.length; i++) {
    if (isOverland(week[i].leg)) {
      run.push(week[i])
    } else {
      flush()
      extra.push(`path=color:0x33333366%7Cweight:2%7Cgeodesic:true%7C${pt(week[i - 1])}%7C${pt(week[i])}`)
      run = [week[i]]
    }
  }
  flush()
  extra.push(`markers=size:mid%7Ccolor:green%7Clabel:S%7C${pt(week[0])}`)
  extra.push(`markers=size:mid%7Ccolor:red%7Clabel:E%7C${pt(week[week.length - 1])}`)

  const raw = await fetchMap({
    lat: view.zoom === 1 ? 0 : view.lat,
    lon: view.lon,
    zoom: view.zoom,
    maptype: 'terrain',
    width: side,
    height: side,
    extra,
  })
  return {
    buffer: await sharp(raw).jpeg({ quality: 85 }).toBuffer(),
    width: side * 2,
    height: side * 2,
    alt: `Map of this week's route from ${week[0].locationName} (S) to ${week[week.length - 1].locationName} (E)`,
  }
}

// --- Text ----------------------------------------------------------------------

const buildRecapText = (week, seen, seenStates) => {
  let miles = 0
  for (let i = 1; i < week.length; i++) {
    miles += haversineMi(week[i - 1].lat, week[i - 1].lon, week[i].lat, week[i].lon)
  }
  const weekCountries = new Set(week.map((v) => v.countryCode || v.country).filter(Boolean))
  const newOnes = []
  for (const v of week) {
    const k = v.countryCode || v.country
    const newCountry = k && !seen.has(k)
    if (newCountry) {
      seen.add(k)
      newOnes.push(`${v.country}${v.countryCode ? ' ' + flag(v.countryCode) : ''}`)
    }
    // A new country's first state is part of that news, not its own.
    const st = passportState(v.lat, v.lon, v.countryCode)
    if (st && !seenStates.has(st.postal)) {
      seenStates.add(st.postal)
      if (!newCountry) newOnes.push(st.name)
    }
  }

  const withTemp = week.filter((v) => v.tempF != null)
  const withElev = week.filter((v) => v.elevationFt != null)
  const max = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) ? b : a), arr[0])
  const min = (arr, f) => arr.reduce((a, b) => (f(b) < f(a) ? b : a), arr[0])

  const lines = [
    '📅 Week in review',
    `${plural(week.length, 'stop')} · ${plural(weekCountries.size, 'country', 'countries')} · ${distanceText(miles)} traveled`,
  ]
  if (newOnes.length) {
    const shown = newOnes.slice(0, 3).join(', ')
    lines.push(`🆕 New: ${shown}${newOnes.length > 3 ? ` (+${newOnes.length - 3} more)` : ''}`)
  }
  if (withElev.length) {
    const hi = max(withElev, (v) => v.elevationFt)
    lines.push(`⛰️ Highest: ${num(hi.elevationFt)} ft near ${hi.locationName}`)
  }
  if (withTemp.length) {
    const cold = min(withTemp, (v) => v.tempF)
    const hot = max(withTemp, (v) => v.tempF)
    lines.push(`🥶 Coldest: ${num(cold.tempF)}°F near ${cold.locationName}`.replace(/-(\d)/, '−$1'))
    lines.push(`🥵 Hottest: ${num(hot.tempF)}°F near ${hot.locationName}`.replace(/-(\d)/, '−$1'))
  }

  // Trim optional lines from the bottom until it fits.
  while (lines.length > 2 && graphemes(lines.join('\n')) > 300) lines.pop()
  return toRichText([{ text: lines.join('\n') }])
}

/** Build the recap for the past 7 days. Returns { text, facets, images } or null. */
const buildRecap = async () => {
  const cutoff = Date.now() - WEEK_MS
  const week = visitsSince(cutoff)
  if (week.length < 2) return null
  const seenBefore = countriesVisited(cutoff)
  const statesBefore = statesVisited(cutoff)

  const images = []
  const collage = await buildCollage(week)
  if (collage) images.push(collage)
  images.push(await buildRouteMap(week))

  return { ...buildRecapText(week, seenBefore, statesBefore), images }
}

module.exports = { buildRecap, markRecapDone, pruneThumbs, recapDue, saveThumb }
