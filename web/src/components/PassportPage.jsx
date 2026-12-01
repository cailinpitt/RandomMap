import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadPassport, loadWorld } from '../lib/data.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { useDark } from '../lib/theme.js'
import { MAP_STYLES } from './JourneyMap.jsx'

// Stamp "ink" per continent.
const INK = {
  Africa: 'text-amber-700 border-amber-600/60 dark:text-amber-400 dark:border-amber-400/50',
  Asia: 'text-rose-700 border-rose-600/60 dark:text-rose-400 dark:border-rose-400/50',
  Europe: 'text-indigo-700 border-indigo-600/60 dark:text-indigo-400 dark:border-indigo-400/50',
  'North America': 'text-emerald-700 border-emerald-600/60 dark:text-emerald-400 dark:border-emerald-400/50',
  'South America': 'text-lime-700 border-lime-600/60 dark:text-lime-400 dark:border-lime-400/50',
  Oceania: 'text-sky-700 border-sky-600/60 dark:text-sky-400 dark:border-sky-400/50',
  Antarctica: 'text-slate-600 border-slate-500/60 dark:text-slate-300 dark:border-slate-400/50',
}
const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'Antarctica']

// A small, stable tilt per country so the grid looks hand-stamped.
const tilt = (cc) => {
  let h = 0
  for (const ch of cc) h = (h * 31 + ch.charCodeAt(0)) % 997
  return ((h % 7) - 3) * 0.6
}

function PassportMap({ visits }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const dark = useDark()

  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current,
      style: dark ? MAP_STYLES.dark : MAP_STYLES.light,
      center: [10, 25],
      zoom: 0.6,
      minZoom: 0,
      attributionControl: { compact: true },
      dragRotate: false,
      renderWorldCopies: false,
    })
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 })

    const add = async () => {
      if (map.getSource('world')) return
      const world = await loadWorld()
      for (const f of world.features) f.properties.visits = visits.get(f.properties.cc)?.visits || 0
      map.addSource('world', { type: 'geojson', data: world })
      map.addLayer({
        id: 'world-fill',
        type: 'fill',
        source: 'world',
        filter: ['>', ['get', 'visits'], 0],
        paint: {
          'fill-color': [
            'interpolate', ['linear'], ['log10', ['max', ['get', 'visits'], 1]],
            0, '#fdba74',
            1, '#f97316',
            2, '#c2410c',
            2.8, '#7c2d12',
          ],
          'fill-opacity': 0.75,
        },
      })
      map.addLayer({
        id: 'world-line',
        type: 'line',
        source: 'world',
        filter: ['>', ['get', 'visits'], 0],
        paint: { 'line-color': dark ? '#0d1117' : '#ffffff', 'line-width': 0.5 },
      })
    }
    map.on('style.load', add)
    map.on('mousemove', 'world-fill', (e) => {
      const p = e.features[0].properties
      map.getCanvas().style.cursor = 'pointer'
      popup
        .setLngLat(e.lngLat)
        .setHTML(`<strong>${p.name}</strong><br>${num(p.visits)} stop${p.visits === 1 ? '' : 's'}`)
        .addTo(map)
    })
    map.on('mouseleave', 'world-fill', () => {
      map.getCanvas().style.cursor = ''
      popup.remove()
    })
    map.on('click', 'world-fill', (e) => {
      document.getElementById(`stamp-${e.features[0].properties.cc}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    return () => map.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visits, dark])

  return (
    <div className="relative h-64 sm:h-80 lg:h-[26rem] overflow-hidden rounded-xl border border-slate-200 dark:border-gh-border">
      <div ref={container} className="absolute inset-0" />
    </div>
  )
}

function Stamp({ c }) {
  return (
    <Link
      id={`stamp-${c.cc}`}
      to={`/stop/${c.first.n}`}
      className={`group block rounded-xl border-2 border-dashed bg-white/80 dark:bg-gh-surface/80 p-3 transition-transform hover:-translate-y-0.5 hover:rotate-0 ${
        INK[c.continent] || INK.Antarctica
      }`}
      style={{ transform: `rotate(${tilt(c.cc)}deg)` }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-3xl leading-none" aria-hidden="true">
          {flag(c.cc) || '🏳️'}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-wider opacity-80">{c.continent}</span>
      </div>
      <div className="mt-2 font-bold uppercase tracking-wide leading-tight">{c.name}</div>
      <div className="mt-1 text-xs opacity-90">
        {num(c.visits)} stop{c.visits === 1 ? '' : 's'}
      </div>
      <div className="mt-2 border-t border-current/30 pt-1.5 text-[11px] text-slate-600 dark:text-slate-400">
        First visit {dateLabel(c.first.t)} · <span className="underline decoration-dotted group-hover:text-route">#{num(c.first.n)}</span>
      </div>
    </Link>
  )
}

/** A blank stamp: a country the bot hasn't reached yet. */
function EmptyStamp({ c }) {
  return (
    <div
      className="rounded-xl border-2 border-dashed border-slate-300 dark:border-gh-border p-3 text-slate-400 dark:text-gh-muted"
      style={{ transform: `rotate(${tilt(c.cc) / 2}deg)` }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-3xl leading-none opacity-40 grayscale" aria-hidden="true">
          {flag(c.cc) || '🏳️'}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-wider opacity-80">{c.continent}</span>
      </div>
      <div className="mt-2 font-bold uppercase tracking-wide leading-tight">{c.name}</div>
      <div className="mt-1 text-xs">Not yet visited</div>
    </div>
  )
}

const SORTS = {
  first: { label: 'First visit', fn: (a, b) => a.first.n - b.first.n },
  recent: { label: 'Newest', fn: (a, b) => b.first.n - a.first.n },
  visits: { label: 'Most visits', fn: (a, b) => b.visits - a.visits },
  name: { label: 'A–Z', fn: (a, b) => a.name.localeCompare(b.name) },
}

export default function PassportPage() {
  const [data, setData] = useState(null)
  const [sort, setSort] = useState('first')
  const [continent, setContinent] = useState(null)

  useEffect(() => {
    loadPassport().then(setData)
  }, [])

  const visits = useMemo(() => new Map((data?.countries || []).map((c) => [c.cc, c])), [data])
  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Loading passport…</div>

  const shown = data.countries.filter((c) => !continent || c.continent === continent).sort(SORTS[sort].fn)
  const unvisited = (data.unvisited || []).filter((c) => !continent || c.continent === continent)
  const pct = Math.round((data.countries.length / data.total) * 100)

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      <section>
        <h1 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">🛂</span> Passport
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-gh-muted">
          {data.countries.length} of {data.total} countries &amp; territories visited
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-gh-subtle">
          <div className="h-full rounded-full bg-route" style={{ width: `${pct}%` }} />
        </div>
      </section>

      <PassportMap visits={visits} />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface p-0.5">
            {Object.entries(SORTS).map(([k, s]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSort(k)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  sort === k ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-gh-muted hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[null, ...CONTINENTS].map((c) => (
              <button
                key={c || 'all'}
                type="button"
                onClick={() => setContinent(c)}
                className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                  continent === c
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                    : 'border-slate-200 dark:border-gh-border text-slate-600 dark:text-gh-muted hover:border-slate-400'
                }`}
              >
                {c || 'All'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((c) => (
            <Stamp key={c.cc} c={c} />
          ))}
        </div>
      </section>

      {unvisited.length > 0 && (
        <section className="space-y-3 pt-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">
            Not yet visited · {unvisited.length}
            {continent ? ` in ${continent}` : ''}
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {unvisited.map((c) => (
              <EmptyStamp key={c.cc} c={c} />
            ))}
          </div>
        </section>
      )}
    </main>
  )
}
