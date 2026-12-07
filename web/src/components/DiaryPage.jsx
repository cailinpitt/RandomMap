import { useEffect, useMemo, useRef, useState } from 'react'
import { countryPath, loadDiary, loadWorld, thumbUrl } from '../lib/data.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { useDark } from '../lib/theme.js'

const CARD = 'rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface'
const mi = (x) => `${num(x)} mi`
const deg = (x) => `${num(x)}°F`.replace('-', '−')
const list = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
const near = (s) => (s.name.startsWith('Remote ') ? `somewhere remote in ${s.name.slice(7)}` : `near ${s.name}`)

// Weeks are the bot's (US Central), so show their dates there too.
const TZ = 'America/Chicago'
const shortDate = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ })
const year = (t) => new Date(t * 1000).toLocaleDateString('en-US', { year: 'numeric', timeZone: TZ })
const weekRange = (w) => `${shortDate(w.first.t)} – ${shortDate(w.last.t)}, ${year(w.last.t)}`

/** The week as a few sentences, from its numbers. */
const story = (w, ongoing) => {
  const out = []
  const when = ongoing ? 'So far this week' : 'This week'
  const newOnes = [...w.newCountries.map((c) => c.name), ...(w.newStates || []).map((s) => s.name)]
  if (!w.journey) {
    out.push(
      `${when} the bot jumped to ${num(w.stops)} random spots in ${w.countries.length} countries across ${list(w.continents)}, starting ${near(w.first)} and ending ${near(w.last)}.`
    )
    if (w.countries[0]) out.push(`It landed in ${w.countries[0].name} most often (${w.countries[0].stops} times).`)
  } else {
    const legs = []
    if (w.legs.walk) legs.push(`walked ${w.legs.walk.count} legs (${mi(w.legs.walk.mi)})`)
    if (w.legs.ferry) legs.push(`took ${w.legs.ferry.count} ferr${w.legs.ferry.count === 1 ? 'y' : 'ies'} (${mi(w.legs.ferry.mi)})`)
    if (w.legs.flight) legs.push(`caught ${w.legs.flight.count} flight${w.legs.flight.count === 1 ? '' : 's'} (${mi(w.legs.flight.mi)})`)
    for (const l of w.landmarks) legs.push(`made a special stop at ${l.landmark}`)
    if (w.legs.antipode) legs.push('jumped to the opposite side of the planet')
    if (w.legs.teleport) {
      // The week journey mode began: random jumps first, then the journey.
      out.push(`${when} started with ${num(w.legs.teleport.count)} random jumps, starting ${near(w.first)}; then the bot set off on its journey.`)
      if (legs.length) out.push(`It ${list(legs)}, ending ${near(w.last)}.`)
    } else {
      out.push(`${when} the bot traveled from ${near(w.first)} to ${near(w.last)}.`)
      if (legs.length) out.push(`It ${list(legs)}.`)
    }
    if (w.longest && w.longest.mi > 300) {
      out.push(`The longest hop was ${mi(w.longest.mi)}, from ${w.longest.from.name} to ${w.longest.to.name}.`)
    }
    out.push(`It passed through ${w.countries.length} ${w.countries.length === 1 ? 'country' : 'countries'}.`)
  }
  if (newOnes.length) out.push(`First visit${newOnes.length === 1 ? '' : 's'}: ${list(newOnes)}!`)
  if (w.hottest && w.coldest && w.hottest.n !== w.coldest.n) {
    out.push(`Temperatures ran from ${deg(w.coldest.value)} ${near(w.coldest)} to ${deg(w.hottest.value)} ${near(w.hottest)}.`)
  }
  if (w.highest && w.highest.value > 3000) out.push(`Its highest stop was ${num(w.highest.value)} ft, ${near(w.highest)}.`)
  return out.join(' ')
}

// --- Route sketch ------------------------------------------------------------------

/** Equirectangular view around the route (whole world when it's spread wide). */
const viewFor = (route) => {
  let lons = route.map((p) => p[1])
  const lats = route.map((p) => p[0])
  let shift = 0
  if (Math.max(...lons) - Math.min(...lons) > 180) {
    // Try unwrapping across the antimeridian before giving up and showing the world.
    const un = lons.map((l) => (l < 0 ? l + 360 : l))
    if (Math.max(...un) - Math.min(...un) < Math.max(...lons) - Math.min(...lons)) {
      lons = un
      shift = 360
    }
  }
  let [w, e, s, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)]
  const padX = Math.max(4, (e - w) * 0.15)
  const padY = Math.max(3, (n - s) * 0.15)
  ;[w, e, s, n] = [w - padX, e + padX, Math.max(-85, s - padY), Math.min(85, n + padY)]
  if (e - w > 200) [w, e, s, n] = [-180, 180, -60, 80]
  return { w, e, s, n, shift }
}

function RouteSketch({ week }) {
  const canvas = useRef(null)
  const [visible, setVisible] = useState(false)
  const dark = useDark()

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '300px' })
    io.observe(canvas.current)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    loadWorld().then((world) => {
      const c = canvas.current
      if (cancelled || !c) return
      const W = c.clientWidth
      const H = c.clientHeight
      const dpr = devicePixelRatio || 1
      c.width = W * dpr
      c.height = H * dpr
      const ctx = c.getContext('2d')
      ctx.scale(dpr, dpr)
      const v = viewFor(week.route)
      // Keep the map's aspect ratio honest: fit the view inside the canvas.
      const sx = W / (v.e - v.w)
      const sy = H / (v.n - v.s)
      const k = Math.min(sx, sy)
      const ox = (W - (v.e - v.w) * k) / 2
      const oy = (H - (v.n - v.s) * k) / 2
      const px = (lon) => ox + (lon - v.w) * k
      const py = (lat) => oy + (v.n - lat) * k

      ctx.fillStyle = dark ? '#0d1117' : '#e0f2fe'
      ctx.fillRect(0, 0, W, H)
      ctx.fillStyle = dark ? '#21262d' : '#f8fafc'
      ctx.strokeStyle = dark ? '#30363d' : '#cbd5e1'
      ctx.lineWidth = 0.6
      for (const shift of v.shift ? [0, 360] : [0]) {
        for (const f of world.features) {
          for (const poly of f.geometry.coordinates) {
            ctx.beginPath()
            for (const ring of poly) {
              ring.forEach(([lon, lat], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, px(lon + shift), py(lat)))
              ctx.closePath()
            }
            ctx.fill('evenodd')
            ctx.stroke()
          }
        }
      }

      const pts = week.route.map(([lat, lon, leg]) => [px(v.shift && lon < 0 ? lon + v.shift : lon), py(lat), leg])
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (let i = 1; i < pts.length; i++) {
        const walk = pts[i][2] === 'w' || pts[i][2] === 'b'
        ctx.strokeStyle = walk ? '#d9480f' : 'rgba(217, 72, 15, 0.35)'
        ctx.lineWidth = walk ? 2 : 1
        ctx.setLineDash(walk ? [] : [3, 3])
        ctx.beginPath()
        ctx.moveTo(pts[i - 1][0], pts[i - 1][1])
        ctx.lineTo(pts[i][0], pts[i][1])
        ctx.stroke()
      }
      ctx.setLineDash([])
      ctx.fillStyle = dark ? '#2dd4bf' : '#0f766e'
      for (const [x, y] of pts) {
        ctx.beginPath()
        ctx.arc(x, y, 2, 0, Math.PI * 2)
        ctx.fill()
      }
      // Start and end.
      for (const [[x, y], color] of [
        [pts[0], '#64748b'],
        [pts.at(-1), '#d9480f'],
      ]) {
        ctx.beginPath()
        ctx.arc(x, y, 4.5, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = dark ? '#0d1117' : '#ffffff'
        ctx.stroke()
      }
    })
    return () => {
      cancelled = true
    }
  }, [visible, week, dark])

  return (
    <canvas
      ref={canvas}
      className="block aspect-[2/1] w-full rounded-lg"
      role="img"
      aria-label={`Route from ${week.first.name} to ${week.last.name}`}
    />
  )
}

// --- Entries -----------------------------------------------------------------------

function Entry({ w, ongoing, journey }) {
  const currentN = journey.stops.at(-1).n
  const stopPath = (n) => (n === currentN ? '/' : `/stop/${n}`)
  const byN = useMemo(() => new Map(journey.stops.map((s) => [s.n, s])), [journey])
  const weekNo = +w.week.split('-W')[1]
  const miles = Object.values(w.legs).reduce((a, l) => a + l.mi, 0)

  return (
    <article id={w.week} className={`${CARD} scroll-mt-20 overflow-hidden`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-slate-200 dark:border-gh-border px-4 py-3">
        <h2 className="font-bold tracking-tight">
          <a href={`#${w.week}`} className="hover:text-route">
            Week {weekNo}
          </a>
          <span className="ml-2 text-sm font-normal text-slate-500 dark:text-gh-muted">{weekRange(w)}</span>
        </h2>
        <span className="text-xs text-slate-500 dark:text-gh-muted">
          {ongoing && <span className="mr-2 rounded-full bg-route/10 px-2 py-0.5 font-semibold text-route">In progress</span>}
          {w.journey ? '🧭 On the road' : '🎲 Random jumps'}
        </span>
      </header>
      <div className="grid gap-4 p-4 md:grid-cols-[1fr_minmax(0,22rem)]">
        <div className="space-y-3">
          <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">{story(w, ongoing)}</p>
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-gh-muted">
            <div>
              <dt className="inline">📍 </dt>
              <dd className="inline">
                {num(w.stops)} stops (#{num(w.first.n)}–#{num(w.last.n)})
              </dd>
            </div>
            <div>
              <dt className="inline">📏 </dt>
              <dd className="inline">{mi(miles)}</dd>
            </div>
            {(w.videos.zoom > 0 || w.videos.thennow > 0) && (
              <div>
                <dt className="inline">🎬 </dt>
                <dd className="inline">
                  {list(
                    [w.videos.zoom && `${w.videos.zoom} zoom-in${w.videos.zoom === 1 ? '' : 's'}`, w.videos.thennow && `${w.videos.thennow} then-and-now`].filter(Boolean)
                  )}
                </dd>
              </div>
            )}
          </dl>
          <div className="flex flex-wrap gap-1.5">
            {w.countries.slice(0, 18).map((c) => (
              <Link
                key={c.cc}
                to={countryPath(c.cc)}
                className={`rounded-full border px-2 py-0.5 text-xs hover:border-slate-400 ${
                  w.newCountries.some((x) => x.cc === c.cc)
                    ? 'border-route/60 bg-route/10 text-route'
                    : 'border-slate-200 dark:border-gh-border text-slate-600 dark:text-gh-muted'
                }`}
                title={`${c.stops} stop${c.stops === 1 ? '' : 's'}`}
              >
                {flag(c.cc)} {c.name}
              </Link>
            ))}
            {w.countries.length > 18 && (
              <span className="px-1 py-0.5 text-xs text-slate-500 dark:text-gh-muted">+{w.countries.length - 18} more</span>
            )}
          </div>
          {w.highlights.length > 0 && (
            <ul className="grid grid-cols-4 gap-2">
              {w.highlights.map((n) => (
                <li key={n}>
                  <Link to={stopPath(n)} className="group block overflow-hidden rounded-lg border border-slate-200 dark:border-gh-border" title={byN.get(n)?.name}>
                    <img
                      src={thumbUrl(journey, n)}
                      alt={`Satellite view of stop #${n}${byN.get(n) ? `, ${byN.get(n).name}` : ''}`}
                      loading="lazy"
                      className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {w.recap && (
            <a href={w.recap} target="_blank" rel="noreferrer" className="inline-block text-sm font-medium text-sky-700 dark:text-sky-400 hover:underline">
              🦋 The week’s recap post →
            </a>
          )}
        </div>
        <div>
          <RouteSketch week={w} />
          <p className="mt-1 text-[11px] text-slate-500 dark:text-gh-muted">
            <span className="text-slate-400">●</span> {w.first.name} → <span className="text-route">●</span> {w.last.name}
          </p>
        </div>
      </div>
    </article>
  )
}

const PAGE = 8

export default function DiaryPage({ journey }) {
  const [diary, setDiary] = useState(null)
  const [error, setError] = useState(null)
  const [count, setCount] = useState(PAGE)
  const sentinel = useRef(null)

  useEffect(() => {
    loadDiary().then(setDiary).catch((e) => setError(e.message))
  }, [])
  // Linked straight to a week: show enough entries to include it, then jump.
  useEffect(() => {
    if (!diary || !location.hash) return
    const i = diary.weeks.findIndex((w) => `#${w.week}` === location.hash)
    if (i < 0) return
    setCount((c) => Math.max(c, i + 1))
    requestAnimationFrame(() => document.getElementById(diary.weeks[i].week)?.scrollIntoView())
  }, [diary])
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setCount((c) => c + PAGE), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [diary, count])

  if (error) return <p className="p-8 text-center text-sm text-red-600">Couldn’t load the diary: {error}</p>
  if (!diary) return <div className="p-8 text-center text-sm text-slate-500">Loading the diary…</div>

  const latestT = journey.stops.at(-1).t
  // Journey mode began at the stop before the first walk.
  const firstWalk = journey.stops.findIndex((x) => x.leg === 'walk')
  const journeyStart = firstWalk > 0 ? journey.stops[firstWalk - 1] : null
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-5">
      <section>
        <h1 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">📔</span> Diary
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-gh-muted">
          The journey one week at a time (Monday to Sunday, US Central), with the route, where it went and the best
          views.
          {journeyStart &&
            ` Until ${dateLabel(journeyStart.t)} (stop #${num(journeyStart.n)}), the bot jumped to a random spot every hour.`}
        </p>
      </section>
      {diary.weeks.slice(0, count).map((w, i) => (
        <Entry key={w.week} w={w} ongoing={i === 0 && latestT - w.last.t < 2 * 3600} journey={journey} />
      ))}
      {count < diary.weeks.length && <div ref={sentinel} className="h-10" aria-hidden="true" />}
    </main>
  )
}
