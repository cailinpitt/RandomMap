// Builds post text (with link facets) and the profile description.

const config = require('./config')
const { compass } = require('./geo')

// The reply holding a stop's other images. populate_history.js finds it by this.
const VIEWS_TEXT = '🔎 More views'

const POST_LIMIT = 300 // graphemes
const BIO_LIMIT = 256

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
const graphemes = (s) => [...segmenter.segment(s)].length

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
const num = (n) => Math.round(n).toLocaleString('en-US')
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`

const distanceText = (mi) => (mi < 10 ? `${mi.toFixed(1)} mi` : `${num(mi)} mi`)

const flag = (iso2) =>
  iso2 && /^[A-Z]{2}$/.test(iso2)
    ? String.fromCodePoint(...[...iso2].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : ''

const continentInfo = (continent) =>
  config.CONTINENTS[continent] || config.CONTINENTS['Seven seas (open ocean)']

/**
 * Rich text as a list of segments: { text, link? }. Turns into Bluesky
 * text + facets with correct UTF-8 byte offsets.
 */
const toRichText = (segments) => {
  const enc = new TextEncoder()
  let text = ''
  let bytes = 0
  const facets = []
  for (const seg of segments) {
    const len = enc.encode(seg.text).length
    if (seg.link) {
      facets.push({
        index: { byteStart: bytes, byteEnd: bytes + len },
        features: [{ $type: 'app.bsky.richtext.facet#link', uri: seg.link }],
      })
    }
    text += seg.text
    bytes += len
  }
  return { text, facets }
}

// --- Place naming ------------------------------------------------------------

/**
 * Human name for a stop from the point's country and its nearest town.
 * Returns { title, label, remote, nearestLine } where `title` is the post
 * headline, `label` is the short name used in the bio and later posts, and
 * `nearestLine` (remote stops only) points at the closest town.
 */
const describePlace = (country, town, continent) => {
  const countryLabel = country?.name || continentInfo(continent).label

  if (town && town.mi <= config.NEAR_TOWN_MAX_MI) {
    const townLabel = town.label
    const offset = `${distanceText(town.mi)} ${compass(town.bearingFromTown)} of ${townLabel}`
    let title
    if (town.mi < 1) title = `Somewhere in ${townLabel}`
    else if (country?.iso2 && town.countryCode !== country.iso2) {
      // Just over a border from the nearest town.
      title = `Somewhere in ${country.name}, ${offset}`
    } else title = `Somewhere ${offset}`
    return { title, label: town.listLabel, remote: false, nearestLine: null }
  }

  let nearestLine = null
  if (town) {
    const toward = compass((town.bearingFromTown + 180) % 360)
    nearestLine = `🏘️ Nearest town: ${town.label} (${distanceText(town.mi)} ${toward})`
  }
  return {
    title: `Somewhere remote in ${countryLabel}`,
    label: country ? `Remote ${countryLabel}` : 'Middle of the ocean',
    remote: true,
    nearestLine,
  }
}

// "the last stop (near Kovel, Ukraine)" / "the last stop (remote Mongolia)"
const lastStopText = (from) => {
  if (!from?.locationName) return 'the last stop'
  const name = from.locationName.startsWith('Remote ')
    ? `remote ${from.locationName.slice(7)}`
    : `near ${from.locationName}`
  return `the last stop (${name})`
}

// --- Context lines -----------------------------------------------------------

const hm = (ms) => {
  const mins = Math.round(ms / 60000)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h ? `${h}h ${m}m` : `${m}m`
}

const clockLine = (c) => {
  if (!c) return null
  const d = new Date(c.localNow)
  let h = d.getUTCHours()
  const m = String(d.getUTCMinutes()).padStart(2, '0')
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  const clocks = ['🕛', '🕐', '🕑', '🕒', '🕓', '🕔', '🕕', '🕖', '🕗', '🕘', '🕙', '🕚']
  let line = `${clocks[h % 12]} ${h}:${m} ${ampm} local`

  const nextRise = c.sunrises.find((t) => t > c.localNow)
  const nextSet = c.sunsets.find((t) => t > c.localNow)
  if (!c.sunrises.length && !c.sunsets.length) {
    line += c.isDay ? ' · midnight sun' : ' · polar night'
  } else if (!c.isDay && nextRise && nextRise - c.localNow < 4 * 3600e3) {
    line += ` · sunrise in ${hm(nextRise - c.localNow)}`
  } else if (c.isDay && nextSet && nextSet - c.localNow < 3 * 3600e3) {
    line += ` · sunset in ${hm(nextSet - c.localNow)}`
  }
  return line
}

const weatherLine = (c) => {
  if (!c || c.tempF == null) return null
  let line = `${c.weather.emoji} ${num(c.tempF)}°F`
  if (c.weather.text) line += `, ${c.weather.text}`
  if (c.elevationFt != null && c.elevationFt >= 3) line += ` · ⛰️ ${num(c.elevationFt)} ft`
  return line.replace(/-/g, '−')
}

const legLine = (stop, leg, from) => {
  if (stop.leg === 'landmark') {
    // A landmark is a jump like a flight, so say where it came from.
    if (!leg || !from) return `✨ Special stop: ${stop.landmark}`
    return `✨ Special stop: flew ${distanceText(leg.mi)} from ${lastStopText(from)} to ${stop.landmark}`
  }
  if (stop.leg === 'antipode') {
    return `🔄 Special stop: the exact opposite side of the Earth from ${lastStopText(from)}`
  }
  if (!leg || !from) return null
  const where = lastStopText(from)
  if (stop.leg === 'walk') return `🧭 ${distanceText(leg.mi)} ${compass(leg.bearing)} of ${where}`
  if (stop.leg === 'ferry') return `⛴️ Took a ferry ${distanceText(leg.mi)} ${compass(leg.bearing)} from ${where}`
  return `✈️ Flew ${distanceText(leg.mi)} from ${where}`
}

/** The trip line, from journey.advanceTrip's result, or null. */
const tripLine = (t) => {
  if (!t?.route) return null
  if (t.event === 'start') return `🗺️ New trip: ${t.route.name}, ${distanceText(t.remainingMi)} to ${t.route.end}`
  if (t.event === 'continue') {
    return `🗺️ ${t.route.name}, stop ${t.stopOfTrip}: ${distanceText(t.remainingMi)} to ${t.route.end}`
  }
  return null
}

const monthYear = (ms) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "stop #1,234", linked to that stop's page on the website. */
const stopLink = (n) => ({ text: `stop #${num(n)}`, link: `${config.SITE_URL}/stop/${n}` })

/** "📍 Back near stop #1,234 from March 2026 (12 mi away)", for { visit, mi }, with the stop linked. */
const revisitSegs = (r) =>
  r
    ? [
        { text: '📍 Back near ' },
        stopLink(r.visit.n),
        { text: ` from ${monthYear(r.visit.timestamp)} (${distanceText(r.mi)} away)` },
      ]
    : [{ text: null }]

// --- Post --------------------------------------------------------------------

/**
 * Compose the post. Optional lines are dropped (least important first) until
 * it fits Bluesky's 300-grapheme limit.
 */
const buildPost = ({
  place, stop, countryCode, continent, conditions, article, leg, from, milestones, trip = null, revisit = null,
}) => {
  const coords = `${stop.lat.toFixed(5)}, ${stop.lon.toFixed(5)}`
  const mapsUrl = `https://www.google.com/maps?q=${stop.lat.toFixed(5)},${stop.lon.toFixed(5)}`
  const f = flag(countryCode)
  const emojis = continentInfo(continent).emojis
  const flavor = emojis
    .slice()
    .sort(() => Math.random() - 0.5)
    .slice(0, 3)
    .join(' ')

  // Each optional block has a drop priority (lower = dropped first).
  const blocks = [
    { prio: 9, segs: [{ text: place.title + (f ? ` ${f}` : '') }] },
    { prio: 9, segs: [{ text: coords, link: mapsUrl }] },
    { prio: 7, segs: [{ text: legLine(stop, leg, from) }] },
    { prio: 7, segs: [{ text: tripLine(trip) }] },
    { prio: 6, segs: revisitSegs(revisit) },
    { prio: 6, segs: [{ text: place.nearestLine }] },
    { prio: 4, segs: [{ text: clockLine(conditions) }] },
    { prio: 5, segs: [{ text: weatherLine(conditions) }] },
    article && {
      prio: 3,
      segs:
        article.kind === 'town'
          ? [{ text: '📖 About ' }, { text: article.title, link: article.url }]
          : [
              { text: '📖 Nearby: ' },
              { text: article.title, link: article.url },
              { text: ` (${distanceText(article.distanceMi)})` },
            ],
    },
    ...milestones.map((m) => ({ prio: 8, segs: [{ text: m }] })),
    { prio: 1, segs: [{ text: flavor }] },
  ].filter((b) => b && b.segs.every((s) => s.text))

  const render = (bs) => {
    // Headline and coordinates get their own paragraphs; the rest is one block.
    const [title, coord, ...rest] = bs
    const segs = [...title.segs, { text: '\n\n' }, ...coord.segs]
    if (rest.length) segs.push({ text: '\n\n' })
    rest.forEach((b, i) => {
      if (i) segs.push({ text: '\n' })
      segs.push(...b.segs)
    })
    return toRichText(segs)
  }

  let kept = blocks
  let rt = render(kept)
  while (graphemes(rt.text) > POST_LIMIT) {
    const minPrio = Math.min(...kept.slice(2).map((b) => b.prio))
    const idx = kept.findIndex((b, i) => i >= 2 && b.prio === minPrio)
    if (idx < 0) break
    kept = kept.filter((_, i) => i !== idx)
    rt = render(kept)
  }
  return rt
}

// --- Bio ---------------------------------------------------------------------

const DOTS = ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚫']

const buildBio = ({ continent, recentVisits, totalStops, countryCount }) => {
  const info = continentInfo(continent)
  let bio = `Currently somewhere in ${info.label} ${pick(info.emojis)}`
  bio += `\n🧭 ${plural(totalStops, 'stop')} · ${plural(countryCount, 'country', 'countries')} visited`

  if (recentVisits.length) {
    bio += '\n\nRecent Journey:'
    recentVisits.forEach((v, i) => {
      const line = `\n${DOTS[i] || '⚫'} ${v.locationName}`
      if (graphemes(bio + line) <= BIO_LIMIT) bio += line
    })
  }
  return bio
}

module.exports = {
  VIEWS_TEXT,
  buildBio,
  buildPost,
  continentInfo,
  describePlace,
  distanceText,
  flag,
  graphemes,
  monthYear,
  num,
  plural,
  stopLink,
  toRichText,
}
