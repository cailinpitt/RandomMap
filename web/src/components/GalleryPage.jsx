import { useEffect, useMemo, useState } from 'react'
import { loadPassport, loadVideos } from '../lib/data.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import ColorMosaic from './ColorMosaic.jsx'
import StopGrid from './StopGrid.jsx'

const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'Antarctica']
const TABS = {
  stops: { emoji: '🛰️', label: 'Stops' },
  videos: { emoji: '🎬', label: 'Videos' },
  colors: { emoji: '🎨', label: 'Colors' },
}
const VIDEO_KINDS = {
  all: 'All videos',
  thennow: '🕰️ Then & now',
  zoom: '🌍 Zoom-ins',
}

const chip = (on) =>
  `rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
    on
      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
      : 'border-slate-200 dark:border-gh-border text-slate-600 dark:text-gh-muted hover:border-slate-400'
  }`

function StopsTab({ journey }) {
  const [passport, setPassport] = useState(null)
  const [continent, setContinent] = useState(null)
  const [country, setCountry] = useState('')
  const [order, setOrder] = useState('newest')
  useEffect(() => {
    loadPassport().then(setPassport)
  }, [])

  const continentOf = useMemo(() => {
    const m = new Map()
    for (const c of [...(passport?.countries || []), ...(passport?.unvisited || [])]) m.set(c.cc, c.continent)
    return m
  }, [passport])
  const countries = useMemo(
    () =>
      (passport?.countries || [])
        .filter((c) => !continent || c.continent === continent)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [passport, continent]
  )

  const stops = useMemo(() => {
    let list = journey.stops
    if (country) list = list.filter((s) => s.cc === country)
    else if (continent) list = list.filter((s) => continentOf.get(s.cc) === continent)
    return order === 'newest' ? [...list].reverse() : list
  }, [journey, continent, country, order, continentOf])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[null, ...CONTINENTS].map((c) => (
            <button
              key={c || 'all'}
              type="button"
              onClick={() => {
                setContinent(c)
                setCountry('')
              }}
              className={chip(continent === c && !country)}
              disabled={!passport && c !== null}
            >
              {c || 'Everywhere'}
            </button>
          ))}
        </div>
        <select
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface px-2 py-1 text-xs"
          aria-label="Country"
        >
          <option value="">All countries{continent ? ` in ${continent}` : ''}</option>
          {countries.map((c) => (
            <option key={c.cc} value={c.cc}>
              {flag(c.cc)} {c.name} ({num(c.visits)})
            </option>
          ))}
        </select>
        <select
          value={order}
          onChange={(e) => setOrder(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface px-2 py-1 text-xs"
          aria-label="Order"
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <span className="text-xs text-slate-500 dark:text-gh-muted">{num(stops.length)} stops</span>
      </div>
      <StopGrid journey={journey} stops={stops} />
    </div>
  )
}

function VideosTab({ kind, setKind }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    loadVideos().then(setData).catch((e) => setError(e.message))
  }, [])
  if (error) return <p className="py-10 text-center text-sm text-red-600">Couldn’t load videos: {error}</p>
  if (!data) return <p className="py-10 text-center text-sm text-slate-500">Loading videos…</p>
  const videos = data.videos.filter((v) => kind === 'all' || v.kind === kind)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {Object.entries(VIDEO_KINDS).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={chip(kind === k)}>
            {label}
          </button>
        ))}
        <span className="ml-1 text-xs text-slate-500 dark:text-gh-muted">{num(videos.length)} videos</span>
      </div>
      {kind === 'thennow' && (
        <p className="text-sm text-slate-600 dark:text-gh-muted">
          Places that visibly changed between old and new satellite imagery: new towns, fields, roads, rivers that moved.
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {videos.map((v) => {
          const [title, ...credit] = (v.text || '').split('\n')
          return (
            <li key={v.mp4} className="overflow-hidden rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface">
              <video
                src={v.mp4}
                poster={v.poster || undefined}
                controls
                playsInline
                muted
                loop
                preload="none"
                aria-label={v.alt || title}
                className="w-full bg-black"
                style={v.w && v.h ? { aspectRatio: `${v.w} / ${v.h}` } : { aspectRatio: '1 / 1' }}
              />
              <div className="space-y-0.5 p-3">
                <div className="text-sm font-semibold">{title}</div>
                <Link to={`/stop/${v.n}`} className="block truncate text-sm text-sky-700 dark:text-sky-400 hover:underline">
                  #{num(v.n)} · {v.name} {flag(v.cc)}
                </Link>
                {v.t && <div className="text-xs text-slate-500 dark:text-gh-muted">{dateLabel(v.t)}</div>}
                {credit.length > 0 && <div className="text-[10px] text-slate-500 dark:text-gh-muted">{credit.join(' ')}</div>}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Tab and video filter live in the hash, so #videos and #then-and-now can be linked. */
const fromHash = () => {
  const h = location.hash.slice(1)
  if (h === 'then-and-now') return { tab: 'videos', kind: 'thennow' }
  if (h === 'zoom-ins') return { tab: 'videos', kind: 'zoom' }
  if (h === 'videos') return { tab: 'videos', kind: 'all' }
  if (h === 'colors') return { tab: 'colors', kind: 'all' }
  return { tab: 'stops', kind: 'all' }
}
const HASH = { all: 'videos', thennow: 'then-and-now', zoom: 'zoom-ins' }

export default function GalleryPage({ journey }) {
  const [{ tab, kind }, setView] = useState(fromHash)
  const show = (next) => {
    setView(next)
    const hash = next.tab === 'videos' ? `#${HASH[next.kind]}` : next.tab === 'colors' ? '#colors' : ''
    history.replaceState(null, '', location.pathname + hash)
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 space-y-5">
      <section>
        <h1 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">🖼️</span> Gallery
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-gh-muted">
          Every stop from above, and the videos posted along the way.
        </p>
      </section>
      <div className="flex gap-1 border-b border-slate-200 dark:border-gh-border">
        {Object.entries(TABS).map(([k, t]) => (
          <button
            key={k}
            type="button"
            onClick={() => show({ tab: k, kind })}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              tab === k
                ? 'border-route text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-gh-muted hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span aria-hidden="true">{t.emoji}</span> {t.label}
          </button>
        ))}
      </div>
      {tab === 'stops' && <StopsTab journey={journey} />}
      {tab === 'videos' && <VideosTab kind={kind} setKind={(k) => show({ tab, kind: k })} />}
      {tab === 'colors' && <ColorMosaic journey={journey} />}
    </main>
  )
}
