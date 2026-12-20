// Export the journey for the website (web/).
//
//   node scripts/export-web.js [--db=PATH] [--out=DIR] [--media-base=URL]
//
// Defaults: --db=./randommap.db, --out=./web/public/data,
//           --media-base=https://data.randommap.fyi
//
// Writes:
//   journey.json         every stop, compact, for the maps
//   stops/<n>.json       one stop's full detail (post text, images, prev/next)
//   countries.json       passport: per-country visits and first visit, and
//                        the same for the 50 US states
//   world.geojson        simplified country shapes for the passport map
//   states/<xx>.geojson  one US state's simplified shape, for its state page
//   stats.json           totals, records and breakdowns for the stats page
//   videos.json          every video reply (zoom-ins, then-and-now), newest first
//   colors.json          each stop's average image color, for the mosaic
//   diary.json           one entry per week: route, stats, highlights, recap link
//
// Lookalikes and colors come from tmp/image-features.json
// (scripts/image-features.js); stops without features just go without.
//
// Post text and links come from the database for stops posted since the bot
// started saving them (visits.post_text); older stops use the Bluesky copy.
//
// Images and videos: the archived copies on R2 (scripts/sync-media.js) for
// stops that have been synced; otherwise the copies Bluesky already hosts for
// each post, looked up via the public API and cached in
// tmp/bsky-posts-cache.json so re-runs are fast. The fallback keeps the site
// complete during the backfill and in local development.

const fs = require('fs')
const path = require('path')
const { DatabaseSync } = require('node:sqlite')

const arg = (name, fallback) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`))
  return a ? a.slice(name.length + 3) : fallback
}

const ROOT = path.join(__dirname, '..')
const DB = arg('db', path.join(ROOT, 'randommap.db'))
// Where archived media is served from (scripts/sync-media.js).
const MEDIA_BASE = arg('media-base', 'https://data.randommap.fyi')
const OUT = arg('out', path.join(ROOT, 'web', 'public', 'data'))
const CACHE = path.join(ROOT, 'tmp', 'bsky-posts-cache.json')

const countries = require(path.join(ROOT, 'data', 'countries.json'))
const { countryName: nameForCode } = require(path.join(ROOT, 'lib', 'land.js'))
const { haversineMi } = require(path.join(ROOT, 'lib', 'geo.js'))
const { findLookalikes } = require(path.join(ROOT, 'lib', 'lookalikes.js'))
const { passportState, states: usStates } = require(path.join(ROOT, 'lib', 'states.js'))
const { describeWeather } = require(path.join(ROOT, 'lib', 'context.js'))
const config = require(path.join(ROOT, 'lib', 'config.js'))
const trips = require(path.join(ROOT, 'lib', 'trips.js'))
const FEATURES = path.join(ROOT, 'tmp', 'image-features.json')
// Same lookup the bot uses (territories sharing a parent's code get the parent's name).
const countryName = { get: nameForCode }

const LEG_CODES = { start: 's', walk: 'w', flight: 'f', landmark: 'l', antipode: 'a', ferry: 'b' }

// --- Bluesky post lookups (text + image URLs) -----------------------------------

const loadCache = () => {
  try {
    return JSON.parse(fs.readFileSync(CACHE, 'utf8'))
  } catch {
    return {}
  }
}

const fetchPosts = async (uris, cache) => {
  // Re-fetch entries cached before links (facets) were kept.
  const missing = uris.filter((u) => u && (!(u in cache) || (cache[u] && !('links' in cache[u]))))
  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25)
    const qs = batch.map((u) => `uris=${encodeURIComponent(u)}`).join('&')
    const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${qs}`)
    if (!res.ok) throw new Error(`getPosts HTTP ${res.status}`)
    const { posts } = await res.json()
    const byUri = new Map(posts.map((p) => [p.uri, p]))
    for (const uri of batch) {
      const p = byUri.get(uri)
      cache[uri] = p
        ? {
            text: p.record.text,
            // Link facets: UTF-8 byte ranges of the text plus their URL.
            links: (p.record.facets || []).flatMap((f) =>
              f.features
                .filter((x) => x.$type === 'app.bsky.richtext.facet#link')
                .map((x) => ({ start: f.index.byteStart, end: f.index.byteEnd, uri: x.uri }))
            ),
            images: (p.embed?.images || []).map((im) => ({
              thumb: im.thumb,
              full: im.fullsize,
              alt: im.alt,
              w: im.aspectRatio?.width,
              h: im.aspectRatio?.height,
            })),
          }
        : null // deleted post
    }
    process.stdout.write(`\r  Bluesky posts: ${Math.min(i + 25, missing.length)}/${missing.length}`)
    await new Promise((r) => setTimeout(r, 150))
  }
  if (missing.length) {
    process.stdout.write('\n')
    fs.mkdirSync(path.dirname(CACHE), { recursive: true })
    fs.writeFileSync(CACHE, JSON.stringify(cache))
  }
}

// --- Video replies -------------------------------------------------------------------
// Zoom-in and then/now videos are replies under a stop's post. Walk the bot's
// own feed (newest first) collecting replies with a video, keyed by the root
// post they belong to. Cached; each run only reads until it reaches replies
// it has already seen.
const pdsFor = async (did) => {
  const doc = await (await fetch(`https://plc.directory/${did}`)).json()
  return doc.service.find((s) => s.id === '#atproto_pds').serviceEndpoint
}

const fetchVideoReplies = async (did, cache) => {
  cache.videos = cache.videos || {} // reply uri -> video
  const pds = cache.pds || (cache.pds = await pdsFor(did))
  let cursor
  let pages = 0
  let sawKnown = false
  do {
    const qs = new URLSearchParams({ actor: did, limit: '100', filter: 'posts_with_replies' })
    if (cursor) qs.set('cursor', cursor)
    const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?${qs}`)
    if (!res.ok) throw new Error(`getAuthorFeed HTTP ${res.status}`)
    const page = await res.json()
    for (const { post: p } of page.feed) {
      if (p.author.did !== did || !p.record.reply || !p.record.embed?.video) continue
      if (cache.videos[p.uri]) {
        sawKnown = true
        continue
      }
      const cid = p.record.embed.video.ref?.$link
      cache.videos[p.uri] = {
        root: p.record.reply.root.uri,
        t: Math.round(Date.parse(p.record.createdAt) / 1000),
        kind: p.record.text.startsWith('🕰') ? 'thennow' : 'zoom',
        text: p.record.text,
        alt: p.record.embed.alt || '',
        w: p.record.embed.aspectRatio?.width,
        h: p.record.embed.aspectRatio?.height,
        poster: p.embed?.thumbnail || null,
        // The original mp4 as uploaded, straight from the account's PDS.
        mp4: `${pds}/xrpc/com.atproto.sync.getBlob?did=${did}&cid=${cid}`,
      }
    }
    cursor = page.cursor
    pages++
    process.stdout.write(`\r  Video replies: ${Object.keys(cache.videos).length} (page ${pages})`)
  } while (cursor && !sawKnown)
  process.stdout.write('\n')
  fs.writeFileSync(CACHE, JSON.stringify(cache))
}

// --- Weekly recap posts ------------------------------------------------------------
// Top-level posts starting "📅 Week in review", keyed by the week they recap.
// Reads the feed back until it passes the newest recap already cached (or ~7
// weeks on the first run).
const RECAP_PREFIX = '📅 Week in review'
const fetchRecaps = async (did, cache) => {
  cache.recaps = cache.recaps || {} // week -> { url, t }
  const newest = Math.max(0, ...Object.values(cache.recaps).map((r) => r.t))
  let cursor
  let pages = 0
  while (pages < 12) {
    const qs = new URLSearchParams({ actor: did, limit: '100', filter: 'posts_no_replies' })
    if (cursor) qs.set('cursor', cursor)
    const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?${qs}`)
    if (!res.ok) throw new Error(`getAuthorFeed HTTP ${res.status}`)
    const page = await res.json()
    pages++
    let oldest = Infinity
    for (const { post: p } of page.feed) {
      if (p.author.did !== did) continue
      const t = Math.round(Date.parse(p.record.createdAt) / 1000)
      oldest = Math.min(oldest, t)
      if (!p.record.text.startsWith(RECAP_PREFIX)) continue
      cache.recaps[weekKey(t)] = { t, url: `https://bsky.app/profile/${did}/post/${p.uri.split('/').pop()}` }
    }
    cursor = page.cursor
    if (!cursor || oldest < newest) break
  }
  fs.writeFileSync(CACHE, JSON.stringify(cache))
}

// The bot's week: Monday to Sunday in its own time zone (US Central), keyed
// like "2026-W48", the same as lib/recap.js.
const TZ = 'America/Chicago'
const localDate = (t) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(new Date(t * 1000))
      .map((x) => [x.type, x.value])
  )
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day))
}
const weekKey = (t) => {
  const d = localDate(t)
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

// Old posts had satellite, hybrid, terrain; newer ones satellite, hybrid,
// locator, and sometimes a Street View photo.
const imageKind = (i, alt = '') => {
  if (/street-level/i.test(alt)) return 'street'
  return ['satellite', 'hybrid', 'locator', 'street'][i] || 'image'
}

// --- Simplified world shapes for the passport map ------------------------------

const simplifyRing = (ring, scale = 10) => {
  const out = []
  for (const [lon, lat] of ring) {
    const p = [Math.round(lon * scale) / scale, Math.round(lat * scale) / scale]
    const last = out[out.length - 1]
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p)
  }
  return out
}

const worldGeoJSON = () => ({
  type: 'FeatureCollection',
  features: countries
    .map((c) => {
      const polys = c.polygons
        .map((rings) => rings.map((r) => simplifyRing(r)).filter((r) => r.length >= 4))
        .filter((rings) => rings.length)
      if (!polys.length) return null
      return {
        type: 'Feature',
        properties: { cc: c.iso2 || c.name, name: c.name },
        geometry: { type: 'MultiPolygon', coordinates: polys },
      }
    })
    .filter(Boolean),
})

// One US state at 0.01° (about half a mile), finer than the world map's 0.1°
// so Rhode Island and Delaware keep their shape.
const stateGeoJSON = (s) => ({
  type: 'Feature',
  properties: { code: s.postal, name: s.name },
  geometry: {
    type: 'MultiPolygon',
    coordinates: s.polygons
      .map((rings) => rings.map((r) => simplifyRing(r, 100)).filter((r) => r.length >= 4))
      .filter((rings) => rings.length),
  },
})

// --- Stats ---------------------------------------------------------------------------

const buildStats = (visits, generatedAt) => {
  const ref = (v, value) => ({
    n: v.n,
    name: v.location_name,
    cc: v.country_code || v.country || null,
    t: Math.round(v.timestamp / 1000),
    ...(value === undefined ? {} : { value: Math.round(value * 10) / 10 }),
  })
  const extreme = (rows, field, pick) => {
    const have = rows.filter((v) => v[field] != null)
    if (!have.length) return null
    const best = have.reduce((a, b) => (pick(b[field], a[field]) ? b : a))
    return ref(best, best[field])
  }

  // Before journey mode the bot jumped somewhere random every hour (recorded
  // as flights); count those hops as teleports. Journey mode starts at the
  // stop before the first walk.
  const firstWalk = visits.findIndex((v) => v.leg === 'walk')
  const journeyStart = firstWalk > 0 ? firstWalk - 1 : visits.length
  const legs = {
    teleport: { count: 0, mi: 0 },
    walk: { count: 0, mi: 0 },
    flight: { count: 0, mi: 0 },
    landmark: { count: 0, mi: 0 },
    antipode: { count: 0, mi: 0 },
    ferry: { count: 0, mi: 0 },
  }
  let longestFlight = null
  let longestWalk = null
  let streak = 0
  let bestStreak = null
  for (let i = 1; i < visits.length; i++) {
    const a = visits[i - 1]
    const b = visits[i]
    const mi = haversineMi(a.lat, a.lon, b.lat, b.lon)
    const leg = i <= journeyStart ? 'teleport' : legs[b.leg] ? b.leg : 'flight'
    legs[leg].count++
    legs[leg].mi += mi
    const hop = { mi: Math.round(mi), from: ref(a), to: ref(b) }
    const overland = leg === 'walk' || leg === 'ferry'
    if (!overland && leg !== 'teleport' && (!longestFlight || mi > longestFlight.mi)) longestFlight = hop
    if (leg === 'walk' && (!longestWalk || mi > longestWalk.mi)) longestWalk = hop
    // Longest run of consecutive overland stops (ferries included).
    streak = overland ? streak + 1 : 0
    if (streak && (!bestStreak || streak > bestStreak.stops)) {
      bestStreak = { stops: streak, from: ref(visits[i - streak]), to: ref(b) }
    }
  }
  const totalMi = Object.values(legs).reduce((sum, l) => sum + l.mi, 0)
  for (const l of Object.values(legs)) l.mi = Math.round(l.mi)

  const count = (key) => {
    const m = new Map()
    for (const v of visits) {
      const k = key(v)
      if (k) m.set(k, (m.get(k) || 0) + 1)
    }
    return m
  }
  const continents = [...count((v) => v.continent)]
    .map(([name, stops]) => ({ name, stops }))
    .sort((a, b) => b.stops - a.stops)
  const countryStops = [...count((v) => v.country_code || v.country)]
    .map(([cc, stops]) => ({ cc, name: nameForCode(cc) || cc, stops }))
    .sort((a, b) => b.stops - a.stops)

  const withWeather = visits.filter((v) => v.temp_f != null)
  const first = visits[0]
  const last = visits[visits.length - 1]
  return {
    generatedAt,
    stops: visits.length,
    days: Math.max(1, Math.round((last.timestamp - first.timestamp) / 86400000)),
    since: ref(first),
    totalMi: Math.round(totalMi),
    legs,
    journeySince: journeyStart < visits.length ? ref(visits[journeyStart]) : null,
    longestFlight,
    longestWalk,
    longestOverland: bestStreak,
    records: {
      northernmost: extreme(visits, 'lat', (a, b) => a > b),
      southernmost: extreme(visits, 'lat', (a, b) => a < b),
      easternmost: extreme(visits, 'lon', (a, b) => a > b),
      westernmost: extreme(visits, 'lon', (a, b) => a < b),
      hottest: extreme(visits, 'temp_f', (a, b) => a > b),
      coldest: extreme(visits, 'temp_f', (a, b) => a < b),
      highest: extreme(visits, 'elevation_ft', (a, b) => a > b),
      lowest: extreme(visits, 'elevation_ft', (a, b) => a < b),
    },
    // Weather and elevation are recorded from this stop on.
    weatherSince: withWeather.length ? ref(withWeather[0]) : null,
    // [n, t, tempF, elevationFt] for every stop with weather, oldest first.
    weather: withWeather.map((v) => [
      v.n,
      Math.round(v.timestamp / 1000),
      Math.round(v.temp_f * 10) / 10,
      v.elevation_ft == null ? null : Math.round(v.elevation_ft),
    ]),
    continents,
    topCountries: countryStops.slice(0, 12),
    landmarks: visits.filter((v) => v.landmark).map((v) => ({ ...ref(v), landmark: v.landmark })),
    trips: buildTrips(visits, ref),
    conditions: buildConditions(visits, ref),
  }
}

// Themed trips (lib/trips.js), newest first: each run of consecutive stops
// on the same trip, and whether it made it to the end.
const buildTrips = (visits, ref) => {
  const out = []
  for (let i = 0; i < visits.length; i++) {
    const id = visits[i].trip
    if (!id || (i > 0 && visits[i - 1].trip === id)) continue
    let j = i
    while (j + 1 < visits.length && visits[j + 1].trip === id) j++
    const route = trips.find((t) => t.id === id)
    const last = visits[j]
    const end = route?.waypoints.at(-1)
    out.push({
      id,
      name: route?.name || id,
      end: route?.end || null,
      stops: j - i + 1,
      from: ref(visits[i]),
      to: ref(last),
      finished: !!end && haversineMi(last.lat, last.lon, end[0], end[1]) <= config.TRIP_ARRIVE_MI,
      // Still going if it's the latest stop and hasn't finished.
      ongoing: j === visits.length - 1,
    })
  }
  for (const t of out) if (t.finished) t.ongoing = false
  return out.reverse()
}

// Sky conditions at each stop, from the stops that recorded them.
const buildConditions = (visits, ref) => {
  const have = visits.filter((v) => v.weather_code != null)
  if (!have.length) return null
  const kinds = new Map()
  for (const v of have) {
    const w = describeWeather(v.weather_code, !!v.is_day)
    const key = w.text || 'unknown'
    const k = kinds.get(key) || { text: key, emoji: describeWeather(v.weather_code, true).emoji, stops: 0 }
    k.stops++
    kinds.set(key, k)
  }
  return {
    since: ref(have[0]),
    stops: have.length,
    day: have.filter((v) => v.is_day).length,
    night: have.filter((v) => v.is_day === 0).length,
    weather: [...kinds.values()].sort((a, b) => b.stops - a.stops),
  }
}

// --- Diary -----------------------------------------------------------------------------

const buildDiary = (visits, videos, recaps) => {
  const ref = (v) => ({ n: v.n, name: v.location_name, cc: v.country_code || v.country || null, t: Math.round(v.timestamp / 1000) })
  const firstWalk = visits.findIndex((v) => v.leg === 'walk')
  const journeyStartN = firstWalk > 0 ? visits[firstWalk - 1].n : Infinity
  const videosByN = new Map()
  for (const v of videos) videosByN.set(v.n, [...(videosByN.get(v.n) || []), v.kind])

  const weeks = new Map()
  for (const [i, v] of visits.entries()) {
    const key = weekKey(Math.round(v.timestamp / 1000))
    if (!weeks.has(key)) weeks.set(key, [])
    weeks.get(key).push({ v, prev: visits[i - 1] })
  }

  const seen = new Set()
  const seenStates = new Set()
  const out = []
  for (const [week, rows] of weeks) {
    const legs = {}
    let longest = null
    const countries = new Map()
    const newCountries = []
    const newStates = []
    const continents = new Set()
    let zoom = 0
    let thennow = 0
    for (const { v, prev } of rows) {
      const cc = v.country_code || v.country
      let countryFirst = false
      if (cc) {
        countries.set(cc, (countries.get(cc) || 0) + 1)
        if (!seen.has(cc)) {
          seen.add(cc)
          countryFirst = true
          if (v.n > 1) newCountries.push(cc)
        }
      }
      // New US states, as the bot counts them: a new country's first state
      // is part of that news, not its own.
      const st = passportState(v.lat, v.lon, v.country_code)
      if (st && !seenStates.has(st.postal)) {
        seenStates.add(st.postal)
        if (v.n > 1 && !countryFirst) newStates.push({ code: st.postal, name: st.name })
      }
      if (v.continent) continents.add(v.continent)
      for (const kind of videosByN.get(v.n) || []) kind === 'thennow' ? thennow++ : zoom++
      if (!prev) continue
      const mi = haversineMi(prev.lat, prev.lon, v.lat, v.lon)
      const leg = v.n <= journeyStartN ? 'teleport' : v.leg || 'flight'
      legs[leg] = legs[leg] || { count: 0, mi: 0 }
      legs[leg].count++
      legs[leg].mi += mi
      if (leg !== 'teleport' && (!longest || mi > longest.mi)) longest = { mi: Math.round(mi), leg, from: ref(prev), to: ref(v) }
    }
    for (const l of Object.values(legs)) l.mi = Math.round(l.mi)
    const vs = rows.map((r) => r.v)
    const extreme = (field, pick) => {
      const have = vs.filter((v) => v[field] != null)
      if (!have.length) return null
      const best = have.reduce((a, b) => (pick(b[field], a[field]) ? b : a))
      return { ...ref(best), value: Math.round(best[field]) }
    }
    // The most detailed images, one per country.
    const perCountry = new Set()
    const highlights = [...vs]
      .filter((v) => v.score != null)
      .sort((a, b) => b.score - a.score)
      .filter((v) => {
        const k = v.country_code || v.country || v.n
        if (perCountry.has(k)) return false
        perCountry.add(k)
        return true
      })
      .slice(0, 4)
      .map((v) => v.n)
    const nameFor = (cc) => nameForCode(cc) || cc
    out.push({
      week,
      stops: vs.length,
      first: ref(vs[0]),
      last: ref(vs[vs.length - 1]),
      journey: vs[vs.length - 1].n > journeyStartN,
      legs,
      longest,
      countries: [...countries]
        .map(([cc, stops]) => ({ cc, name: nameFor(cc), stops }))
        .sort((a, b) => b.stops - a.stops),
      newCountries: newCountries.map((cc) => ({ cc, name: nameFor(cc) })),
      newStates,
      continents: [...continents],
      hottest: extreme('temp_f', (a, b) => a > b),
      coldest: extreme('temp_f', (a, b) => a < b),
      highest: extreme('elevation_ft', (a, b) => a > b),
      landmarks: vs.filter((v) => v.landmark).map((v) => ({ ...ref(v), landmark: v.landmark })),
      videos: { zoom, thennow },
      highlights,
      // [lat, lon, legCode] for the route sketch.
      route: vs.map((v) => [Math.round(v.lat * 100) / 100, Math.round(v.lon * 100) / 100, LEG_CODES[v.leg] || 'f']),
      recap: recaps[week]?.url || null,
    })
  }
  return out.reverse() // newest first
}

// --- Main ----------------------------------------------------------------------------

const main = async () => {
  const db = new DatabaseSync(DB, { readOnly: true })

  // Archived media from R2 where synced; Bluesky's copies otherwise (e.g.
  // mid-backfill, or local dev without the archive).
  const hasMediaTable = !!db.prepare("SELECT name FROM sqlite_master WHERE name = 'media'").get()
  const archived = new Map()
  if (hasMediaTable) {
    for (const m of db.prepare('SELECT * FROM media ORDER BY n, idx').all()) {
      if (!archived.has(m.n)) archived.set(m.n, [])
      archived.get(m.n).push(m)
    }
  }
  const url = (p) => `${MEDIA_BASE}/${p}`
  const stopMedia = (v, post) => {
    const rows = archived.get(v.n) || []
    const images = rows.filter((m) => !['zoom', 'thennow'].includes(m.kind))
    const videos = rows.filter((m) => ['zoom', 'thennow'].includes(m.kind))
    // Bluesky's copies: the post's images, then those in its views reply.
    const posted = [...(post?.images || []), ...((v.views_uri && cache[v.views_uri]?.images) || [])]
    return {
      images: images.length
        ? images.map((m) => ({ kind: m.kind, thumb: url(m.thumb), full: url(m.full), original: url(m.original), alt: m.alt, w: m.w, h: m.h }))
        : posted.map((im, j) => ({ kind: imageKind(j, im.alt), ...im })),
      videos: videos.length
        ? videos.map((m) => ({ kind: m.kind, text: m.caption, alt: m.alt, w: m.w, h: m.h, poster: url(m.thumb), mp4: url(m.full), t: Math.round(m.t / 1000) }))
        : (videosByRoot.get(v.uri) || []).map(({ root, ...video }) => video),
    }
  }
  const visits = db.prepare('SELECT * FROM visits ORDER BY n').all()
  console.log(`Exporting ${visits.length} stops from ${DB}`)

  const cache = loadCache()
  // Stops with their text saved and their images archived need nothing from Bluesky.
  await fetchPosts(
    visits.filter((v) => !(v.post_text && archived.has(v.n))).flatMap((v) => [v.uri, v.views_uri]),
    cache
  )
  const did = visits.find((v) => v.uri)?.uri.split('/')[2]
  if (did) await fetchVideoReplies(did, cache)
  if (did) {
    try {
      await fetchRecaps(did, cache)
    } catch (err) {
      console.log(`  Recap lookup failed: ${err.message}`)
    }
  }

  // Lookalikes and colors from the image features, when present.
  let features = {}
  try {
    features = JSON.parse(fs.readFileSync(FEATURES, 'utf8'))
  } catch {}
  const lookalikes = findLookalikes(features)
  const videosByRoot = new Map()
  for (const v of Object.values(cache.videos || {})) {
    if (!videosByRoot.has(v.root)) videosByRoot.set(v.root, [])
    videosByRoot.get(v.root).push(v)
  }
  for (const list of videosByRoot.values()) list.sort((a, b) => a.t - b.t)

  fs.mkdirSync(path.join(OUT, 'stops'), { recursive: true })

  // journey.json: [n, lat, lon, name, countryKey, legCode, unixSeconds]
  // countryKey is the ISO code, or the country's name where it has none
  // (Somaliland, N. Cyprus), the same key as countries.json.
  const round4 = (x) => Math.round(x * 1e4) / 1e4
  const journey = {
    generatedAt: new Date().toISOString(),
    // Archived media: <mediaBase>/media/<n>/satellite-400.webp etc.
    mediaBase: MEDIA_BASE,
    stops: visits.map((v) => [
      v.n,
      round4(v.lat),
      round4(v.lon),
      v.location_name,
      v.country_code || v.country || null,
      LEG_CODES[v.leg] || 'f',
      Math.round(v.timestamp / 1000),
    ]),
  }

  // countries.json
  // Same key the bot uses for "countries visited": the ISO code, or the name
  // for places Natural Earth leaves without one (Somaliland, N. Cyprus,
  // Siachen Glacier), so the site's count matches the bio and dashboard.
  const byCountry = new Map()
  for (const v of visits) {
    const cc = v.country_code || v.country
    if (!cc) continue
    let c = byCountry.get(cc)
    if (!c) {
      c = { cc, name: countryName.get(cc) || v.country || cc, continent: v.continent, visits: 0, first: null, last: null }
      byCountry.set(cc, c)
    }
    c.visits++
    if (!c.first) c.first = { n: v.n, t: Math.round(v.timestamp / 1000), name: v.location_name }
    c.last = { n: v.n, t: Math.round(v.timestamp / 1000), name: v.location_name }
  }
  // Every country code once, with its continent from the largest entry that
  // has it (territories can share a parent's code), for "not yet visited".
  const allCountries = new Map()
  const bboxArea = ([w, s, e, n]) => (e - w) * (n - s)
  for (const c of [...countries].sort((a, b) => bboxArea(a.bbox) - bboxArea(b.bbox))) {
    const key = c.iso2 || c.name
    allCountries.set(key, { cc: key, name: c.iso2 ? countryName.get(c.iso2) : c.name, continent: c.continent })
  }
  // US states, from the stop's coordinates (the post's place name is the
  // nearest town, which can be across a state line). DC isn't a state, so a
  // stop there stamps nothing.
  const byState = new Map()
  const stateOfStop = new Map() // n -> { code, name }, for the stop files
  for (const v of visits) {
    const s = passportState(v.lat, v.lon, v.country_code)
    if (!s) continue
    stateOfStop.set(v.n, { code: s.postal, name: s.name })
    let st = byState.get(s.postal)
    if (!st) {
      st = { code: s.postal, name: s.name, visits: 0, first: null, last: null, stops: [] }
      byState.set(s.postal, st)
    }
    st.visits++
    st.stops.push(v.n)
    if (!st.first) st.first = { n: v.n, t: Math.round(v.timestamp / 1000), name: v.location_name }
    st.last = { n: v.n, t: Math.round(v.timestamp / 1000), name: v.location_name }
  }
  const allStates = usStates.filter((s) => s.postal !== 'DC')
  const passport = {
    generatedAt: journey.generatedAt,
    total: allCountries.size,
    countries: [...byCountry.values()].sort((a, b) => a.first.n - b.first.n),
    unvisited: [...allCountries.values()]
      .filter((c) => !byCountry.has(c.cc))
      .sort((a, b) => a.name.localeCompare(b.name)),
    states: {
      total: allStates.length,
      visited: [...byState.values()].sort((a, b) => a.first.n - b.first.n),
      unvisited: allStates
        .filter((s) => !byState.has(s.postal))
        .map((s) => ({ code: s.postal, name: s.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    },
  }
  journey.totals = { stops: visits.length, countries: byCountry.size, ofCountries: passport.total }

  // stops/<n>.json
  for (const [i, v] of visits.entries()) {
    const post = v.uri ? cache[v.uri] : null
    const stop = {
      n: v.n,
      lat: v.lat,
      lon: v.lon,
      name: v.location_name,
      remote: !!v.remote,
      country: countryName.get(v.country_code) || v.country,
      countryCode: v.country_code,
      state: stateOfStop.get(v.n) || null,
      // The bot's "🆕 First visit to …" milestones, for stops posted before
      // it announced states (or before it announced anything).
      firstVisit: {
        country: v.n > 1 && byCountry.get(v.country_code || v.country)?.first.n === v.n,
        state: !!stateOfStop.get(v.n) && v.n > 1 && byState.get(stateOfStop.get(v.n).code).first.n === v.n &&
          byCountry.get('US').first.n !== v.n,
      },
      continent: v.continent,
      leg: v.leg,
      legMi: v.leg_mi,
      landmark: v.landmark,
      zoom: v.zoom,
      tempF: v.temp_f,
      elevationFt: v.elevation_ft,
      t: Math.round(v.timestamp / 1000),
      post: v.uri
        ? `https://bsky.app/profile/${v.uri.split('/')[2]}/post/${v.uri.split('/').pop()}`
        : null,
      text: v.post_text || post?.text || null,
      links: v.post_links ? JSON.parse(v.post_links) : post?.links || [],
      // Recorded from when the bot started saving them; null before.
      weather: v.weather_code != null ? { code: v.weather_code, ...describeWeather(v.weather_code, !!v.is_day) } : null,
      isDay: v.is_day == null ? null : !!v.is_day,
      localTime: v.local_time || null,
      article: v.article_url ? { title: v.article_title, url: v.article_url } : null,
      streetview: v.streetview == null ? null : !!v.streetview,
      trip: v.trip ? { id: v.trip, name: trips.find((t) => t.id === v.trip)?.name || v.trip } : null,
      revisitOf: v.revisit_of || null,
      ...stopMedia(v, post),
      lookalikes: lookalikes.get(v.n) || [],
      prev: i > 0 ? visits[i - 1].n : null,
      next: i < visits.length - 1 ? visits[i + 1].n : null,
    }
    fs.writeFileSync(path.join(OUT, 'stops', `${v.n}.json`), JSON.stringify(stop))
  }

  // videos.json: every video reply, newest first, for the gallery.
  const videos = []
  for (const v of visits) {
    const post = v.uri ? cache[v.uri] : null
    for (const video of stopMedia(v, post).videos) {
      videos.push({ n: v.n, name: v.location_name, cc: v.country_code || v.country || null, ...video })
    }
  }
  videos.sort((a, b) => b.n - a.n || (a.t || 0) - (b.t || 0))

  fs.writeFileSync(path.join(OUT, 'journey.json'), JSON.stringify(journey))
  fs.writeFileSync(path.join(OUT, 'stats.json'), JSON.stringify(buildStats(visits, journey.generatedAt)))
  const hex = (rgb) => rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
  fs.writeFileSync(
    path.join(OUT, 'colors.json'),
    JSON.stringify({
      generatedAt: journey.generatedAt,
      // [n, "rrggbb"], oldest first
      colors: visits.filter((v) => features[v.n]).map((v) => [v.n, hex(features[v.n].rgb)]),
    })
  )
  fs.writeFileSync(
    path.join(OUT, 'diary.json'),
    JSON.stringify({ generatedAt: journey.generatedAt, weeks: buildDiary(visits, videos, cache.recaps || {}) })
  )
  fs.writeFileSync(path.join(OUT, 'videos.json'), JSON.stringify({ generatedAt: journey.generatedAt, videos }))
  fs.writeFileSync(path.join(OUT, 'countries.json'), JSON.stringify(passport))
  fs.writeFileSync(path.join(OUT, 'world.geojson'), JSON.stringify(worldGeoJSON()))
  fs.mkdirSync(path.join(OUT, 'states'), { recursive: true })
  for (const s of usStates) {
    if (s.postal === 'DC') continue
    fs.writeFileSync(path.join(OUT, 'states', `${s.postal.toLowerCase()}.geojson`), JSON.stringify(stateGeoJSON(s)))
  }

  const size = (f) => `${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} KB`
  console.log(
    `journey.json ${size('journey.json')}, countries.json ${size('countries.json')}, ` +
      `world.geojson ${size('world.geojson')}, ${visits.length} stop files`
  )
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
