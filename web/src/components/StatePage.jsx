import { useEffect, useMemo, useState } from 'react'
import { loadPassport, loadStateShape } from '../lib/data.js'
import { dateLabel, num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { stateEmoji } from '../lib/states.js'
import { AreaMap } from './CountryPage.jsx'
import StopGrid from './StopGrid.jsx'

export default function StatePage({ journey, code }) {
  const [passport, setPassport] = useState(null)
  useEffect(() => {
    loadPassport().then(setPassport)
  }, [])

  const state = useMemo(() => {
    if (!passport) return null
    const states = passport.states
    const key = code.toUpperCase()
    const visited = states?.visited.find((s) => s.code === key)
    if (visited) return { ...visited, visited: true }
    const other = states?.unvisited.find((s) => s.code === key)
    return other ? { ...other, visited: false } : false
  }, [passport, code])

  const stops = useMemo(() => {
    if (!state?.stops) return []
    const ns = new Set(state.stops)
    return journey.stops.filter((s) => ns.has(s.n))
  }, [journey, state])
  const newestFirst = useMemo(() => [...stops].reverse(), [stops])

  useEffect(() => {
    if (state) document.title = `${state.name} ${stateEmoji(state.code)} · RandomMap`
  }, [state])

  if (!passport) return <div className="p-8 text-center text-sm text-slate-500">Loading…</div>
  if (state === false) {
    return (
      <div className="p-8 text-center">
        <p className="text-4xl">🧭</p>
        <p className="mt-2 text-sm text-slate-600 dark:text-gh-muted">No state here.</p>
        <Link to="/passport" className="mt-3 inline-block text-sm text-sky-700 dark:text-sky-400 hover:underline">
          ← Passport
        </Link>
      </div>
    )
  }

  const currentN = journey.stops.at(-1).n
  const stopLink = (n) => (n === currentN ? '/' : `/stop/${n}`)
  const usStops = journey.stops.filter((s) => s.cc === 'US').length
  const share = usStops ? state.visits / usStops : 0

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 space-y-5">
      <div className="flex gap-3 text-sm text-slate-500 dark:text-gh-muted">
        <Link to="/passport" className="hover:text-route">
          ← Passport
        </Link>
        <Link to="/country/us" className="hover:text-route">
          🇺🇸 United States
        </Link>
      </div>
      <section className="flex items-start gap-4">
        <span className={`text-5xl leading-none ${state.visited ? '' : 'opacity-40 grayscale'}`} aria-hidden="true">
          {stateEmoji(state.code)}
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{state.name}</h1>
          <p className="text-sm text-slate-600 dark:text-gh-muted">United States</p>
        </div>
      </section>

      {!state.visited ? (
        <p className="rounded-xl border-2 border-dashed border-slate-300 dark:border-gh-border p-6 text-center text-sm text-slate-500 dark:text-gh-muted">
          The bot hasn’t been to {state.name} yet. It picks spots weighted by land area, so small places can take a
          while.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Stops', num(state.visits)],
              ['Of US stops', share < 0.01 ? `${(share * 100).toFixed(1)}%` : `${Math.round(share * 100)}%`],
              ['First visit', <Link key="f" to={stopLink(state.first.n)} className="hover:text-route">{dateLabel(state.first.t)} · #{num(state.first.n)}</Link>],
              ['Latest visit', <Link key="l" to={stopLink(state.last.n)} className="hover:text-route">{dateLabel(state.last.t)} · #{num(state.last.n)}</Link>],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">{k}</dt>
                <dd className="mt-1 text-sm font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {stops.length > 0 && (
            <AreaMap
              shapeKey={state.code}
              loadShape={async () => ({ type: 'FeatureCollection', features: [await loadStateShape(state.code)] })}
              stops={stops}
              currentN={currentN}
            />
          )}
          <StopGrid journey={journey} stops={newestFirst} />
        </>
      )}
    </main>
  )
}
