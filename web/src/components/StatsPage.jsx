import { useEffect, useState } from 'react'
import { countryPath, loadStats } from '../lib/data.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import LineChart from './LineChart.jsx'

const CARD = 'rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface'

function H2({ emoji, children }) {
  return (
    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">
      <span aria-hidden="true">{emoji}</span> {children}
    </h2>
  )
}

function Big({ label, value, sub }) {
  return (
    <div className={`${CARD} p-4`}>
      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500 dark:text-gh-muted">{sub}</div>}
    </div>
  )
}

/** What the sky was doing at each stop. */
function Sky({ c }) {
  const max = Math.max(...c.weather.map((w) => w.stops))
  return (
    <section className="space-y-3">
      <H2 emoji="🌤️">Sky at each stop</H2>
      <div className={`${CARD} p-4 space-y-3 text-sm`}>
        <p>
          Of {num(c.stops)} stops, <strong>{num(c.day)}</strong> were in daylight and <strong>{num(c.night)}</strong> at night.
        </p>
        <ul className="space-y-1.5">
          {c.weather.map((w) => (
            <li key={w.text} className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-center" aria-hidden="true">{w.emoji}</span>
              <span className="w-40 shrink-0 capitalize">{w.text}</span>
              <span className="h-2 rounded-full bg-route/70" style={{ width: `${Math.max(2, (w.stops / max) * 60)}%` }} />
              <span className="tabular-nums text-slate-500 dark:text-gh-muted">{num(w.stops)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500 dark:text-gh-muted">
          Recorded from stop #{num(c.since.n)} ({dateLabel(c.since.t)}) on.
        </p>
      </div>
    </section>
  )
}

/** Themed trips: named routes the bot followed for a few days. */
function Trips({ trips, currentN }) {
  return (
    <section className="space-y-3">
      <H2 emoji="🗺️">Trips</H2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {trips.map((t) => (
          <li key={`${t.id}-${t.from.n}`} className={`${CARD} px-4 py-3 text-sm space-y-1`}>
            <div className="flex items-center justify-between gap-2">
              <strong>{t.name}</strong>
              <span className="shrink-0 text-xs text-slate-500 dark:text-gh-muted">
                {t.ongoing ? 'under way' : t.finished ? `🏁 ${t.stops} stops` : `gave up after ${t.stops} stops`}
              </span>
            </div>
            <div className="truncate">
              <StopRef s={t.from} currentN={currentN} /> → <StopRef s={t.to} currentN={currentN} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

const StopRef = ({ s, currentN }) => (
  <Link to={s.n === currentN ? '/' : `/stop/${s.n}`} className="hover:text-route">
    {s.name} <span aria-hidden="true">{flag(s.cc)}</span>
    <span className="text-slate-500 dark:text-gh-muted"> · #{num(s.n)}</span>
  </Link>
)

const coord = (v, pos, neg) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? pos : neg}`
const RECORDS = [
  ['northernmost', '⬆️', 'Northernmost', (v) => coord(v, 'N', 'S')],
  ['southernmost', '⬇️', 'Southernmost', (v) => coord(v, 'N', 'S')],
  ['easternmost', '➡️', 'Easternmost', (v) => coord(v, 'E', 'W')],
  ['westernmost', '⬅️', 'Westernmost', (v) => coord(v, 'E', 'W')],
  ['hottest', '🔥', 'Hottest', (v) => `${num(v)}°F`],
  ['coldest', '🥶', 'Coldest', (v) => `${num(v)}°F`.replace('-', '−')],
  ['highest', '🏔️', 'Highest', (v) => `${num(v)} ft`],
  ['lowest', '🏖️', 'Lowest', (v) => `${num(v)} ft`.replace('-', '−')],
]

function Bars({ rows, currentN, link }) {
  const max = Math.max(...rows.map((r) => r.stops))
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => {
        const label = (
          <>
            {r.cc && <span aria-hidden="true">{flag(r.cc)} </span>}
            {r.name}
          </>
        )
        return (
          <li key={r.name} className="grid grid-cols-[9rem_1fr_3.5rem] items-center gap-2 text-sm sm:grid-cols-[11rem_1fr_4rem]">
            <span className="truncate">{link ? <Link to={link(r)} className="hover:text-route">{label}</Link> : label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-gh-subtle">
              <span className="block h-full rounded-full bg-route/80" style={{ width: `${(r.stops / max) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums text-slate-600 dark:text-gh-muted">{num(r.stops)}</span>
          </li>
        )
      })}
    </ul>
  )
}

const fmtTemp = (v) => `${num(v)}°F`.replace('-', '−')
const fmtFt = (v) => `${num(v)} ft`.replace('-', '−')

/** Temperature and elevation along the journey: two charts, one scale each. */
function WeatherCharts({ weather, journey }) {
  const byN = new Map(journey.stops.map((x) => [x.n, x]))
  const rows = weather.filter(([n]) => byN.has(n))
  const temps = rows.map(([n, t, f]) => ({ t, y: f, stop: byN.get(n) }))
  const elevs = rows.filter((r) => r[3] != null).map(([n, t, , e]) => ({ t, y: e, stop: byN.get(n) }))
  const currentN = journey.stops.at(-1).n
  const recent = rows.slice(-100).reverse()
  return (
    <section className="space-y-4">
      <H2 emoji="🌡️">Weather along the way</H2>
      <div className={`${CARD} p-4`}>
        <h3 className="mb-2 text-sm font-semibold">Temperature at each stop (°F)</h3>
        <LineChart
          points={temps}
          format={fmtTemp}
          label="Temperature at each stop over time"
          refLine={{ value: 32, label: 'Freezing, 32°F' }}
          currentN={currentN}
        />
      </div>
      {elevs.length > 1 && (
        <div className={`${CARD} p-4`}>
          <h3 className="mb-2 text-sm font-semibold">Elevation at each stop (ft)</h3>
          <LineChart points={elevs} format={fmtFt} label="Elevation at each stop over time" currentN={currentN} />
        </div>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-500 dark:text-gh-muted hover:text-slate-900 dark:hover:text-slate-100">
          Show as a table{rows.length > 100 ? ' (latest 100 stops)' : ''}
        </summary>
        <div className="mt-2 max-h-80 overflow-auto rounded-lg border border-slate-200 dark:border-gh-border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-gh-subtle text-left">
              <tr>
                <th className="px-2 py-1.5">Stop</th>
                <th className="px-2 py-1.5">When</th>
                <th className="px-2 py-1.5 text-right">Temp</th>
                <th className="px-2 py-1.5 text-right">Elevation</th>
              </tr>
            </thead>
            <tbody>
              {recent.map(([n, t, f, e]) => (
                <tr key={n} className="border-t border-slate-100 dark:border-gh-border">
                  <td className="px-2 py-1">
                    <StopRef s={{ ...byN.get(n), n }} currentN={currentN} />
                  </td>
                  <td className="px-2 py-1 text-slate-500 dark:text-gh-muted">{dateLabel(t)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{fmtTemp(f)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{e == null ? '—' : fmtFt(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

export default function StatsPage({ journey }) {
  const [s, setStats] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    loadStats().then(setStats).catch((e) => setError(e.message))
  }, [])
  if (error) return <p className="p-8 text-center text-sm text-red-600">Couldn’t load stats: {error}</p>
  if (!s) return <div className="p-8 text-center text-sm text-slate-500">Loading stats…</div>

  const currentN = journey.stops.at(-1).n
  const { totals } = journey
  const earthLaps = s.totalMi / 24901
  const ferries = s.legs.ferry || { count: 0, mi: 0 }
  const journeyLegs = s.legs.walk.count + ferries.count + s.legs.flight.count + s.legs.landmark.count + s.legs.antipode.count

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-8">
      <section>
        <h1 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">📊</span> Stats
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-gh-muted">
          The journey in numbers, since stop #1 on {dateLabel(s.since.t)}.
        </p>
      </section>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Big label="Stops" value={num(s.stops)} sub={`over ${num(s.days)} days`} />
        <Big label="Countries" value={`${totals.countries}`} sub={`of ${totals.ofCountries}, ${Math.round((totals.countries / totals.ofCountries) * 100)}%`} />
        <Big label="Distance" value={s.totalMi >= 1e6 ? `${(s.totalMi / 1e6).toFixed(1)}M mi` : `${num(s.totalMi)} mi`} sub={`${num(earthLaps)} times around the Earth`} />
        <Big label="Continents" value={`${s.continents.length} of 7`} sub={s.continents.length === 7 ? 'every one, even Antarctica' : 'so far'} />
      </section>

      <section className="space-y-3">
        <H2 emoji="🧭">How it got around</H2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={`${CARD} p-4 space-y-2 text-sm`}>
            <p>
              <strong>{num(s.legs.teleport.count)}</strong> random jumps came first: until{' '}
              {s.journeySince ? (
                <StopRef s={s.journeySince} currentN={currentN} />
              ) : (
                'recently'
              )}
              , the bot hopped to a new random spot every hour.
            </p>
            {s.journeySince && (
              <p>
                Since then it’s been on a journey: <strong>{num(s.legs.walk.count)}</strong> walks (
                {num(s.legs.walk.mi)} mi),{' '}
                {ferries.count > 0 && (
                  <>
                    <strong>{num(ferries.count)}</strong> ferr{ferries.count === 1 ? 'y' : 'ies'} ({num(ferries.mi)} mi),{' '}
                  </>
                )}
                <strong>{num(s.legs.flight.count)}</strong> flights ({num(s.legs.flight.mi)} mi)
                {s.legs.landmark.count > 0 && (
                  <>
                    , <strong>{num(s.legs.landmark.count)}</strong> landmark trip{s.legs.landmark.count === 1 ? '' : 's'}
                  </>
                )}
                {s.legs.antipode.count > 0 && (
                  <>
                    , <strong>{num(s.legs.antipode.count)}</strong> antipode jump{s.legs.antipode.count === 1 ? '' : 's'}
                  </>
                )}
                {' '}over {num(journeyLegs)} legs.
              </p>
            )}
          </div>
          <div className={`${CARD} p-4 space-y-2 text-sm`}>
            {s.longestFlight && (
              <p>
                <span aria-hidden="true">✈️</span> Longest flight: <strong>{num(s.longestFlight.mi)} mi</strong>, from{' '}
                <StopRef s={s.longestFlight.from} currentN={currentN} /> to <StopRef s={s.longestFlight.to} currentN={currentN} />
              </p>
            )}
            {s.longestWalk && (
              <p>
                <span aria-hidden="true">🚶</span> Longest walk: <strong>{num(s.longestWalk.mi)} mi</strong>, to{' '}
                <StopRef s={s.longestWalk.to} currentN={currentN} />
              </p>
            )}
            {s.longestOverland && (
              <p>
                <span aria-hidden="true">🛤️</span> Longest overland run: <strong>{num(s.longestOverland.stops)} stops</strong>, from{' '}
                <StopRef s={s.longestOverland.from} currentN={currentN} /> to{' '}
                <StopRef s={s.longestOverland.to} currentN={currentN} />
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <H2 emoji="🏆">Records</H2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {RECORDS.filter(([k]) => s.records[k]).map(([k, emoji, label, fmt]) => (
            <li key={k} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
              <span className="text-xl" aria-hidden="true">
                {emoji}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">{label}</div>
                <div className="truncate text-sm">
                  <StopRef s={s.records[k]} currentN={currentN} />
                </div>
              </div>
              <div className="shrink-0 text-sm font-semibold tabular-nums">{fmt(s.records[k].value)}</div>
            </li>
          ))}
        </ul>
        {s.weatherSince && (
          <p className="text-xs text-slate-500 dark:text-gh-muted">
            Temperature and elevation are recorded from stop #{num(s.weatherSince.n)} ({dateLabel(s.weatherSince.t)}) on.
          </p>
        )}
      </section>

      {s.weather?.length > 1 && <WeatherCharts weather={s.weather} journey={journey} />}

      {s.conditions && <Sky c={s.conditions} />}

      {s.trips?.length > 0 && <Trips trips={s.trips} currentN={currentN} />}

      <section className="grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          <H2 emoji="🌍">Stops by continent</H2>
          <Bars rows={s.continents} currentN={currentN} />
        </div>
        <div className="space-y-3">
          <H2 emoji="🛂">Most-visited countries</H2>
          <Bars rows={s.topCountries} currentN={currentN} link={(r) => countryPath(r.cc)} />
        </div>
      </section>

      {s.landmarks.length > 0 && (
        <section className="space-y-3">
          <H2 emoji="✨">Landmarks visited</H2>
          <ul className="flex flex-wrap gap-2">
            {s.landmarks.map((l) => (
              <li key={l.n}>
                <Link
                  to={l.n === currentN ? '/' : `/stop/${l.n}`}
                  className={`${CARD} inline-block px-3 py-1.5 text-sm hover:border-slate-400 dark:hover:border-slate-500`}
                >
                  {l.landmark} <span aria-hidden="true">{flag(l.cc)}</span>
                  <span className="text-slate-500 dark:text-gh-muted"> · {dateLabel(l.t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
