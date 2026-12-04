import { useEffect, useMemo, useRef, useState } from 'react'
import { countrySlug, loadPassport, loadWorld, statePath } from '../lib/data.js'
import maplibregl from '../lib/maplibre.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link, navigate } from '../lib/router.jsx'
import { stateEmoji } from '../lib/states.js'
import { useDark } from '../lib/theme.js'
import { MAP_FILL, MAP_STYLES } from './JourneyMap.jsx'
import StopGrid from './StopGrid.jsx'

/** Bounds for points, unwrapping across the antimeridian (Russia, Fiji, Alaska). */
const boundsOf = (pts) => {
  let lons = pts.map((p) => p.lon)
  if (Math.max(...lons) - Math.min(...lons) > 180) lons = lons.map((l) => (l < 0 ? l + 360 : l))
  const lats = pts.map((p) => p.lat)
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ]
}

/**
 * A map of one place's stops, with its outline. `shapeKey` names the place;
 * `loadShape` resolves to its outline as a GeoJSON FeatureCollection.
 */
export function AreaMap({ shapeKey, loadShape, stops, currentN }) {
  const container = useRef(null)
  const dark = useDark()

  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current,
      style: dark ? MAP_STYLES.dark : MAP_STYLES.light,
      bounds: boundsOf(stops),
      fitBoundsOptions: { padding: 40, maxZoom: 7 },
      attributionControl: { compact: true },
      dragRotate: false,
      cooperativeGestures: matchMedia('(pointer: coarse)').matches,
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')

    map.on('style.load', async () => {
      const shape = await loadShape().catch(() => null)
      if (!map.getStyle()) return
      map.addSource('country', { type: 'geojson', data: shape || { type: 'FeatureCollection', features: [] } })
      map.addLayer({ id: 'country-fill', type: 'fill', source: 'country', paint: { 'fill-color': '#f97316', 'fill-opacity': 0.12 } })
      map.addLayer({ id: 'country-line', type: 'line', source: 'country', paint: { 'line-color': '#d9480f', 'line-width': 1.2, 'line-opacity': 0.6 } })
      map.addSource('stops', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: stops.map((s) => ({ type: 'Feature', properties: { n: s.n }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })),
        },
      })
      map.addLayer({
        id: 'stops',
        type: 'circle',
        source: 'stops',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 3.5, 8, 7],
          'circle-color': dark ? '#2dd4bf' : '#0f766e',
          'circle-stroke-width': 1,
          'circle-stroke-color': dark ? '#0d1117' : '#ffffff',
        },
      })
    })
    map.on('click', 'stops', (e) => {
      const n = e.features[0].properties.n
      navigate(n === currentN ? '/' : `/stop/${n}`)
    })
    map.on('mouseenter', 'stops', () => (map.getCanvas().style.cursor = 'pointer'))
    map.on('mouseleave', 'stops', () => (map.getCanvas().style.cursor = ''))
    return () => map.remove()
    // loadShape is a new function each render; shapeKey stands in for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeKey, stops, dark, currentN])

  return (
    <div className="relative h-64 sm:h-80 lg:h-[24rem] overflow-hidden rounded-xl border border-slate-200 dark:border-gh-border">
      <div ref={container} style={MAP_FILL} />
    </div>
  )
}

/** The US page's row of states, visited first, linking to each state's page. */
function StateList({ states }) {
  const all = [
    ...[...states.visited].sort((a, b) => a.name.localeCompare(b.name)),
    ...states.unvisited,
  ]
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">
        States · {states.visited.length} of {states.total} visited
      </h2>
      <div className="flex flex-wrap gap-1.5">
        {all.map((s) => (
          <Link
            key={s.code}
            to={statePath(s.code)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors hover:border-slate-400 ${
              s.visits
                ? 'border-slate-200 dark:border-gh-border text-slate-700 dark:text-slate-200'
                : 'border-dashed border-slate-300 dark:border-gh-border text-slate-400 dark:text-gh-muted'
            }`}
          >
            <span aria-hidden="true" className={s.visits ? '' : 'opacity-40 grayscale'}>
              {stateEmoji(s.code)}
            </span>
            {s.name}
            {s.visits ? <span className="text-slate-400 dark:text-gh-muted">{num(s.visits)}</span> : null}
          </Link>
        ))}
      </div>
    </section>
  )
}

export default function CountryPage({ journey, slug }) {
  const [passport, setPassport] = useState(null)
  useEffect(() => {
    loadPassport().then(setPassport)
  }, [])

  const country = useMemo(() => {
    if (!passport) return null
    const visited = passport.countries.find((c) => countrySlug(c.cc) === slug)
    if (visited) return { ...visited, visited: true }
    const other = passport.unvisited.find((c) => countrySlug(c.cc) === slug)
    return other ? { ...other, visited: false } : false
  }, [passport, slug])
  const stops = useMemo(() => (country ? journey.stops.filter((s) => s.cc === country.cc) : []), [journey, country])
  const newestFirst = useMemo(() => [...stops].reverse(), [stops])

  useEffect(() => {
    if (country) document.title = `${country.name} · RandomMap`
  }, [country])

  if (!passport) return <div className="p-8 text-center text-sm text-slate-500">Loading…</div>
  if (country === false) {
    return (
      <div className="p-8 text-center">
        <p className="text-4xl">🧭</p>
        <p className="mt-2 text-sm text-slate-600 dark:text-gh-muted">No country here.</p>
        <Link to="/passport" className="mt-3 inline-block text-sm text-sky-700 dark:text-sky-400 hover:underline">
          ← Passport
        </Link>
      </div>
    )
  }

  const currentN = journey.stops.at(-1).n
  const stopLink = (n) => (n === currentN ? '/' : `/stop/${n}`)
  const share = stops.length / journey.stops.length

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 space-y-5">
      <Link to="/passport" className="text-sm text-slate-500 dark:text-gh-muted hover:text-route">
        ← Passport
      </Link>
      <section className="flex items-start gap-4">
        <span className="text-5xl leading-none" aria-hidden="true">
          {flag(country.cc) || '🏳️'}
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{country.name}</h1>
          <p className="text-sm text-slate-600 dark:text-gh-muted">{country.continent}</p>
        </div>
      </section>

      {!country.visited ? (
        <p className="rounded-xl border-2 border-dashed border-slate-300 dark:border-gh-border p-6 text-center text-sm text-slate-500 dark:text-gh-muted">
          The bot hasn’t been to {country.name} yet. It picks spots weighted by land area, so small places can take a
          while.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Stops', num(stops.length)],
              ['Of the journey', share < 0.01 ? `${(share * 100).toFixed(1)}%` : `${Math.round(share * 100)}%`],
              ['First visit', <Link key="f" to={stopLink(country.first.n)} className="hover:text-route">{dateLabel(country.first.t)} · #{num(country.first.n)}</Link>],
              ['Latest visit', <Link key="l" to={stopLink(country.last.n)} className="hover:text-route">{dateLabel(country.last.t)} · #{num(country.last.n)}</Link>],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">{k}</dt>
                <dd className="mt-1 text-sm font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {stops.length > 0 && (
            <AreaMap
              shapeKey={country.cc}
              loadShape={async () => ({
                type: 'FeatureCollection',
                features: (await loadWorld()).features.filter((f) => f.properties.cc === country.cc),
              })}
              stops={stops}
              currentN={currentN}
            />
          )}
          {country.cc === 'US' && passport.states && <StateList states={passport.states} />}
          <StopGrid journey={journey} stops={newestFirst} />
        </>
      )}
    </main>
  )
}
