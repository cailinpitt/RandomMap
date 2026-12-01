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
//   countries.json       passport: per-country visits and first visit
//   world.geojson        simplified country shapes for the passport map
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
// Same lookup the bot uses (territories sharing a parent's code get the parent's name).
const countryName = { get: nameForCode }

const LEG_CODES = { start: 's', walk: 'w', flight: 'f', landmark: 'l', antipode: 'a' }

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

// Old posts had satellite, hybrid, terrain; newer ones satellite, hybrid,
// locator, and sometimes a Street View photo.
const imageKind = (i, alt = '') => {
  if (/street-level/i.test(alt)) return 'street'
  return ['satellite', 'hybrid', 'locator', 'street'][i] || 'image'
}

// --- Simplified world shapes for the passport map ------------------------------

const simplifyRing = (ring) => {
  const out = []
  for (const [lon, lat] of ring) {
    const p = [Math.round(lon * 10) / 10, Math.round(lat * 10) / 10]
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
        .map((rings) => rings.map(simplifyRing).filter((r) => r.length >= 4))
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
    return {
      images: images.length
        ? images.map((m) => ({ kind: m.kind, thumb: url(m.thumb), full: url(m.full), original: url(m.original), alt: m.alt, w: m.w, h: m.h }))
        : (post?.images || []).map((im, j) => ({ kind: imageKind(j, im.alt), ...im })),
      videos: videos.length
        ? videos.map((m) => ({ kind: m.kind, text: m.caption, alt: m.alt, w: m.w, h: m.h, poster: url(m.thumb), mp4: url(m.full), t: Math.round(m.t / 1000) }))
        : (videosByRoot.get(v.uri) || []).map(({ root, ...video }) => video),
    }
  }
  const visits = db.prepare('SELECT * FROM visits ORDER BY n').all()
  console.log(`Exporting ${visits.length} stops from ${DB}`)

  const cache = loadCache()
  await fetchPosts(visits.map((v) => v.uri), cache)
  const did = visits.find((v) => v.uri)?.uri.split('/')[2]
  if (did) await fetchVideoReplies(did, cache)
  const videosByRoot = new Map()
  for (const v of Object.values(cache.videos || {})) {
    if (!videosByRoot.has(v.root)) videosByRoot.set(v.root, [])
    videosByRoot.get(v.root).push(v)
  }
  for (const list of videosByRoot.values()) list.sort((a, b) => a.t - b.t)

  fs.mkdirSync(path.join(OUT, 'stops'), { recursive: true })

  // journey.json: [n, lat, lon, name, countryCode, legCode, unixSeconds]
  const round4 = (x) => Math.round(x * 1e4) / 1e4
  const journey = {
    generatedAt: new Date().toISOString(),
    stops: visits.map((v) => [
      v.n,
      round4(v.lat),
      round4(v.lon),
      v.location_name,
      v.country_code || null,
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
  const passport = {
    generatedAt: journey.generatedAt,
    total: allCountries.size,
    countries: [...byCountry.values()].sort((a, b) => a.first.n - b.first.n),
    unvisited: [...allCountries.values()]
      .filter((c) => !byCountry.has(c.cc))
      .sort((a, b) => a.name.localeCompare(b.name)),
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
      text: post?.text || null,
      links: post?.links || [],
      ...stopMedia(v, post),
      prev: i > 0 ? visits[i - 1].n : null,
      next: i < visits.length - 1 ? visits[i + 1].n : null,
    }
    fs.writeFileSync(path.join(OUT, 'stops', `${v.n}.json`), JSON.stringify(stop))
  }

  fs.writeFileSync(path.join(OUT, 'journey.json'), JSON.stringify(journey))
  fs.writeFileSync(path.join(OUT, 'countries.json'), JSON.stringify(passport))
  fs.writeFileSync(path.join(OUT, 'world.geojson'), JSON.stringify(worldGeoJSON()))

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
