// After `vite build`: write one HTML file per page so crawlers and link
// previews (Bluesky, search engines) get real titles, descriptions and images
// without running JavaScript, and generate sitemap.xml.
//
// GitHub Pages serves /stop/123 from dist/stop/123.html with a 200, instead of
// the SPA's 404.html fallback. The app itself is unchanged: each file is
// index.html with a page-specific <head> block and <noscript> summary.
//
// Data: PRERENDER_DATA_URL (e.g. https://data.randommap.fyi/data) in CI,
// otherwise web/public/data from scripts/export-web.js.

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stateEmoji } from '../src/lib/states.js'

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(WEB, 'dist')
const SITE = 'https://randommap.fyi'
const MEDIA = 'https://data.randommap.fyi'
const DATA_URL = process.env.PRERENDER_DATA_URL

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const num = (n) => Math.round(n).toLocaleString('en-US')
const flag = (cc) =>
  cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : ''
const date = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const LEGS = { s: 'start', w: 'walk', f: 'flight', l: 'landmark', a: 'antipode' }

const loadData = async (file) => {
  if (DATA_URL) {
    const res = await fetch(`${DATA_URL}/${file}`)
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
    return res.json()
  }
  return JSON.parse(await fs.readFile(path.join(WEB, 'public', 'data', file), 'utf8'))
}

// Same as countrySlug() in src/lib/data.js.
const countrySlug = (cc) =>
  /^[A-Z]{2}$/.test(cc) ? cc.toLowerCase() : cc.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const meta = ({ title, description, url, image, imageSize = [1200, 630], type = 'website' }) =>
  [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="${imageSize[0]}" />`,
    `<meta property="og:image:height" content="${imageSize[1]}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ')

const render = (template, page) =>
  template
    .replace(/<!-- PAGE-META:START[\s\S]*?PAGE-META:END -->/, meta(page))
    .replace('<!-- PAGE-NOSCRIPT -->', page.noscript || '')

const main = async () => {
  const template = await fs.readFile(path.join(DIST, 'index.html'), 'utf8')
  if (!template.includes('PAGE-META:START')) throw new Error('index.html is missing the PAGE-META block')
  const journey = await loadData('journey.json')
  const passport = await loadData('countries.json')
  const stops = journey.stops.map(([n, lat, lon, name, cc, leg, t]) => ({ n, lat, lon, name, cc, leg: LEGS[leg], t }))
  const { totals } = journey
  const current = stops.at(-1)
  const ogImage = `${SITE}/og-image.png`

  const pages = []

  pages.push({
    file: 'index.html',
    url: `${SITE}/`,
    title: 'RandomMap · a bot wandering the Earth',
    description: `Follow @randommap.fyi as it wanders the planet one stop an hour: ${num(totals.stops)} stops in ${totals.countries} countries so far. Aerial imagery, weather, the nearest town, and a passport of every country visited.`,
    image: ogImage,
    noscript: `<p>Latest stop: <a href="/stop/${current.n}">#${num(current.n)}, ${esc(current.name)}</a>.</p>`,
  })
  pages.push({
    file: 'passport.html',
    url: `${SITE}/passport`,
    title: 'Passport · RandomMap',
    description: `${totals.countries} of ${totals.ofCountries} countries and territories visited by the RandomMap bot, with the date it first reached each one.`,
    image: ogImage,
  })
  pages.push({
    file: 'about.html',
    url: `${SITE}/about`,
    title: 'About · RandomMap',
    description: 'A little bot that wanders the planet, posting the view from above once an hour. How it gets around, what’s in a post, and where the data comes from.',
    image: ogImage,
  })

  pages.push({
    file: 'gallery.html',
    url: `${SITE}/gallery`,
    title: 'Gallery · RandomMap',
    description: `Satellite views of all ${num(totals.stops)} stops the RandomMap bot has made, plus every zoom-in and then-and-now video.`,
    image: ogImage,
  })
  pages.push({
    file: 'stats.html',
    url: `${SITE}/stats`,
    title: 'Stats · RandomMap',
    description: 'The RandomMap journey in numbers: distance traveled, the longest flight, the hottest, coldest, highest and northernmost stops, and where the bot spends its time.',
    image: ogImage,
  })

  pages.push({
    file: 'diary.html',
    url: `${SITE}/diary`,
    title: 'Diary · RandomMap',
    description: 'The RandomMap journey one week at a time: the route, the countries it passed through, first visits, weather and the best satellite views of each week.',
    image: ogImage,
  })

  pages.push({
    file: 'daily.html',
    url: `${SITE}/daily`,
    title: 'Guess where · RandomMap daily game',
    description: 'A daily geography puzzle: one of the RandomMap bot’s past stops, seen from above. Five guesses on a map, a new hint after each miss, and a leaderboard.',
    image: ogImage,
  })

  // Country pages: every visited country, and the ones not reached yet.
  const byCountry = new Map()
  for (const s of stops) if (s.cc) (byCountry.get(s.cc) || byCountry.set(s.cc, []).get(s.cc)).push(s)
  for (const c of passport.countries) {
    const list = byCountry.get(c.cc) || []
    const latest = list.at(-1)
    pages.push({
      file: `country/${countrySlug(c.cc)}.html`,
      url: `${SITE}/country/${countrySlug(c.cc)}`,
      title: `${c.name}${flag(c.cc) ? ` ${flag(c.cc)}` : ''} · RandomMap`,
      description: `${num(c.visits)} stop${c.visits === 1 ? '' : 's'} in ${c.name} on RandomMap's journey around the Earth, first reached ${date(c.first.t)}. Satellite views of every one.`,
      image: latest ? `${MEDIA}/media/${latest.n}/satellite.webp` : ogImage,
      imageSize: latest ? [1280, 1280] : undefined,
      noscript:
        `<p><strong>${esc(c.name)}</strong> (${esc(c.continent)}): ${num(c.visits)} stops. Latest:</p><ul>` +
        list.slice(-20).reverse().map((s) => `<li><a href="/stop/${s.n}">#${num(s.n)}, ${esc(s.name)}</a></li>`).join('') +
        '</ul>',
      lastmod: latest ? new Date(latest.t * 1000).toISOString().slice(0, 10) : undefined,
    })
  }
  for (const c of passport.unvisited) {
    pages.push({
      file: `country/${countrySlug(c.cc)}.html`,
      url: `${SITE}/country/${countrySlug(c.cc)}`,
      title: `${c.name} · RandomMap`,
      description: `The RandomMap bot hasn't reached ${c.name} yet. Follow the journey around the Earth, one stop an hour.`,
      image: ogImage,
    })
  }

  // US state pages, the same way. Each visited state lists its stop numbers.
  const stopByN = new Map(stops.map((s) => [s.n, s]))
  for (const st of passport.states?.visited || []) {
    const list = (st.stops || []).map((n) => stopByN.get(n)).filter(Boolean)
    const latest = list.at(-1)
    pages.push({
      file: `state/${st.code.toLowerCase()}.html`,
      url: `${SITE}/state/${st.code.toLowerCase()}`,
      title: `${st.name} ${stateEmoji(st.code)} · RandomMap`,
      description: `${num(st.visits)} stop${st.visits === 1 ? '' : 's'} in ${st.name} on RandomMap's journey around the Earth, first reached ${date(st.first.t)}. Satellite views of every one.`,
      image: latest ? `${MEDIA}/media/${latest.n}/satellite.webp` : ogImage,
      imageSize: latest ? [1280, 1280] : undefined,
      noscript:
        `<p><strong>${esc(st.name)}</strong> (United States): ${num(st.visits)} stops. Latest:</p><ul>` +
        list.slice(-20).reverse().map((s) => `<li><a href="/stop/${s.n}">#${num(s.n)}, ${esc(s.name)}</a></li>`).join('') +
        '</ul>',
      lastmod: latest ? new Date(latest.t * 1000).toISOString().slice(0, 10) : undefined,
    })
  }
  for (const st of passport.states?.unvisited || []) {
    pages.push({
      file: `state/${st.code.toLowerCase()}.html`,
      url: `${SITE}/state/${st.code.toLowerCase()}`,
      title: `${st.name} · RandomMap`,
      description: `The RandomMap bot hasn't reached ${st.name} yet. Follow the journey around the Earth, one stop an hour.`,
      image: ogImage,
    })
  }

  for (const [i, s] of stops.entries()) {
    const prev = stops[i - 1]
    const next = stops[i + 1]
    const where = `${s.name}${flag(s.cc) ? ` ${flag(s.cc)}` : ''}`
    pages.push({
      file: `stop/${s.n}.html`,
      url: `${SITE}/stop/${s.n}`,
      type: 'article',
      title: `Stop #${num(s.n)}: ${where} · RandomMap`,
      description: `Stop #${num(s.n)} of RandomMap's journey around the Earth, posted ${date(s.t)}: ${s.name} (${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}). Satellite imagery, the nearest town, weather and more.`,
      // Archived satellite image; square, so previews show it cropped.
      image: `${MEDIA}/media/${s.n}/satellite.webp`,
      imageSize: [1280, 1280],
      noscript:
        `<p><strong>Stop #${num(s.n)}</strong>: ${esc(s.name)} (${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}), posted ${date(s.t)}.</p>` +
        `<p>${prev ? `<a href="/stop/${prev.n}">← #${num(prev.n)}</a> ` : ''}${next ? `<a href="/stop/${next.n}">#${num(next.n)} →</a>` : ''}</p>`,
      lastmod: new Date(s.t * 1000).toISOString().slice(0, 10),
    })
  }

  await fs.mkdir(path.join(DIST, 'stop'), { recursive: true })
  await fs.mkdir(path.join(DIST, 'country'), { recursive: true })
  await fs.mkdir(path.join(DIST, 'state'), { recursive: true })
  await Promise.all(pages.map((p) => fs.writeFile(path.join(DIST, p.file), render(template, p))))

  const today = new Date().toISOString().slice(0, 10)
  const urls = pages.map(
    (p) => `  <url><loc>${p.url}</loc><lastmod>${p.lastmod || today}</lastmod></url>`
  )
  await fs.writeFile(
    path.join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
  )

  console.log(`Prerendered ${pages.length} pages and sitemap.xml (${stops.length} stops)`)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
