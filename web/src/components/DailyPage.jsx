import { useCallback, useEffect, useRef, useState } from 'react'
import maplibregl from '../lib/maplibre.js'
import { distanceLabel, flag, num } from '../lib/format.js'
import {
  apiUrl, bandColor, loadDaily, loadDailyStats, loadMe, saveNickname, sendGuess, shareText, squareFor,
} from '../lib/game.js'
import { Link } from '../lib/router.jsx'
import { useNow } from '../lib/schedule.js'
import { useDark, useMediaQuery } from '../lib/theme.js'
import { MAP_FILL, MAP_STYLES, greatCircle } from './JourneyMap.jsx'
import Lightbox from './Lightbox.jsx'

const CARD = 'rounded-2xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface'
const MUTED = 'text-slate-500 dark:text-gh-muted'
const BUTTON =
  'rounded-lg bg-route px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-route/90 disabled:cursor-not-allowed disabled:opacity-40'
const HINT_EMOJI = { continent: '🌍', climate: '🌡️', hybrid: '🏷️', country: '🏳️' }

const hms = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}

// --- Map ---------------------------------------------------------------------

const point = (lon, lat, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lon, lat] } })
const collection = (features) => ({ type: 'FeatureCollection', features })

const mapData = (game, pending) => ({
  guesses: collection(
    game.guesses.map((g, i) => point(g.lon, g.lat, { label: String(i + 1), color: bandColor(g.mi, game.solveMi) }))
  ),
  answer: collection(game.answer ? [point(game.answer.lon, game.answer.lat)] : []),
  lines: collection(
    game.answer
      ? game.guesses.map((g) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: greatCircle(g, game.answer) },
        }))
      : []
  ),
  pending: collection(pending ? [point(pending.lon, pending.lat)] : []),
})

/** Click-to-guess world map. Shows past guesses, and the answer once known. */
function GuessMap({ game, pending, onPick }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const dark = useDark()
  const phone = useMediaQuery('(max-width: 1023px)')
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const dataRef = useRef(null)
  dataRef.current = mapData(game, pending)

  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current,
      style: dark ? MAP_STYLES.dark : MAP_STYLES.light,
      center: [10, 20],
      zoom: 0.6,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      cooperativeGestures: phone,
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
    map.on('load', () => {
      const d = dataRef.current
      for (const [id, data] of Object.entries(d)) map.addSource(id, { type: 'geojson', data })
      map.addLayer({
        id: 'lines', type: 'line', source: 'lines',
        paint: { 'line-color': dark ? '#e6edf3' : '#334155', 'line-width': 1.25, 'line-dasharray': [2, 2], 'line-opacity': 0.7 },
      })
      map.addLayer({
        id: 'guesses', type: 'circle', source: 'guesses',
        paint: {
          'circle-radius': 9, 'circle-color': ['get', 'color'],
          'circle-stroke-width': 2, 'circle-stroke-color': dark ? '#0d1117' : '#ffffff',
        },
      })
      map.addLayer({
        id: 'guess-labels', type: 'symbol', source: 'guesses',
        layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true },
        paint: { 'text-color': '#ffffff' },
      })
      map.addLayer({
        id: 'pending', type: 'circle', source: 'pending',
        paint: {
          'circle-radius': 8, 'circle-color': '#d9480f', 'circle-opacity': 0.25,
          'circle-stroke-width': 2.5, 'circle-stroke-color': '#d9480f',
        },
      })
      map.addLayer({
        id: 'answer', type: 'circle', source: 'answer',
        paint: { 'circle-radius': 10, 'circle-color': '#0f766e', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' },
      })
      mapRef.current = map
      sync(map, dataRef.current)
    })
    map.on('click', (e) => {
      const { lng, lat } = e.lngLat.wrap()
      onPickRef.current?.({ lat, lon: lng })
    })
    return () => {
      mapRef.current = null
      map.remove()
    }
    // A theme change rebuilds the map with the other basemap.
  }, [dark, phone])

  const sync = useCallback((map, d) => {
    for (const [id, data] of Object.entries(d)) map.getSource(id)?.setData(data)
  }, [])

  useEffect(() => {
    if (mapRef.current) sync(mapRef.current, dataRef.current)
  })

  // Once the answer is known, frame it with every guess.
  const answerKey = game.answer ? `${game.answer.lat},${game.answer.lon}` : null
  useEffect(() => {
    const map = mapRef.current
    if (!map || !game.answer) return
    const b = new maplibregl.LngLatBounds()
    b.extend([game.answer.lon, game.answer.lat])
    for (const g of game.guesses) b.extend([g.lon, g.lat])
    map.fitBounds(b, { padding: 48, maxZoom: 6, duration: 1200 })
  }, [answerKey, mapRef.current])

  return (
    <div className="relative h-[340px] sm:h-[440px] overflow-hidden rounded-2xl border border-slate-200 dark:border-gh-border">
      <div ref={container} style={MAP_FILL} className={game.finished ? '' : 'cursor-crosshair'} />
    </div>
  )
}

// --- Pieces --------------------------------------------------------------------

function PuzzleImage({ game, view, setView }) {
  const [open, setOpen] = useState(false)
  const views = [{ kind: 'satellite', label: '🛰️ Satellite', src: apiUrl(game.images.satellite) }]
  if (game.images.hybrid) views.push({ kind: 'hybrid', label: '🏷️ Labeled', src: apiUrl(game.images.hybrid) })
  const i = Math.max(0, views.findIndex((v) => v.kind === view))
  const current = views[i]
  return (
    <div className={`${CARD} overflow-hidden`}>
      <button type="button" onClick={() => setOpen(true)} className="block w-full bg-slate-100 dark:bg-gh-subtle" title="View full size">
        <img
          key={current.src}
          src={current.src}
          alt="Today’s mystery satellite view"
          className="aspect-square w-full object-cover"
          draggable={false}
        />
      </button>
      {views.length > 1 && (
        <div className="flex gap-1 border-t border-slate-200 dark:border-gh-border p-1.5">
          {views.map((v) => (
            <button
              key={v.kind}
              type="button"
              onClick={() => setView(v.kind)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-medium ${
                v.kind === current.kind
                  ? 'bg-slate-100 text-slate-900 dark:bg-gh-subtle dark:text-slate-100'
                  : `${MUTED} hover:text-slate-900 dark:hover:text-slate-100`
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}
      {open && (
        <Lightbox
          images={views.map((v) => ({ full: v.src, alt: v.label }))}
          index={i}
          onIndex={(n) => setView(views[n].kind)}
          onClose={() => setOpen(false)}
          labels={views.map((v) => v.label)}
        />
      )}
    </div>
  )
}

function Hints({ game, onShowHybrid }) {
  const slots = game.maxGuesses - 1
  return (
    <ol className={`${CARD} divide-y divide-slate-100 dark:divide-gh-border`}>
      {Array.from({ length: slots }, (_, i) => {
        const h = game.hints[i]
        if (!h)
          return (
            <li key={i} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${MUTED}`}>
              <span aria-hidden="true">🔒</span> Hint {i + 1} unlocks after guess {i + 1}
            </li>
          )
        return (
          <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm">
            <span aria-hidden="true">{HINT_EMOJI[h.kind]}</span>
            <div className="min-w-0 flex-1">
              <span className={`text-xs font-semibold uppercase tracking-wide ${MUTED}`}>{h.label}</span>
              <p>
                {h.kind === 'country' && flag(h.cc) ? `${flag(h.cc)} ` : ''}
                {h.text}{' '}
                {h.kind === 'hybrid' && (
                  <button type="button" onClick={onShowHybrid} className="font-medium text-route hover:underline">
                    Show it
                  </button>
                )}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function GuessList({ game }) {
  return (
    <ol className="grid gap-1.5">
      {Array.from({ length: game.maxGuesses }, (_, i) => {
        const g = game.guesses[i]
        return (
          <li
            key={i}
            className={`flex h-10 items-center gap-3 rounded-lg border px-3 text-sm ${
              g ? 'border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface' : 'border-dashed border-slate-200 dark:border-gh-border'
            }`}
          >
            <span className={`w-4 tabular-nums ${MUTED}`}>{i + 1}</span>
            {g ? (
              <>
                <span aria-hidden="true">{squareFor(g.mi, game.solveMi)}</span>
                <span className="flex-1 font-medium tabular-nums">{distanceLabel(g.mi)} away</span>
                <span className="text-lg" title={g.arrow === '🎯' ? 'Solved' : `Head ${g.bearing}°`}>{g.arrow}</span>
              </>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <div className="grid gap-1">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-xs">
          <span className="w-12 shrink-0 text-right tabular-nums">{r.label}</span>
          <div className="flex-1">
            <div
              className={`rounded px-1.5 py-0.5 text-right font-semibold tabular-nums text-white ${r.mine ? 'bg-route' : 'bg-slate-400 dark:bg-slate-600'}`}
              style={{ width: `${Math.max(8, (r.count / max) * 100)}%` }}
            >
              {r.count}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function NicknameForm({ me, onSaved }) {
  const [value, setValue] = useState(me?.nickname || '')
  const [status, setStatus] = useState(null)
  useEffect(() => setValue(me?.nickname || ''), [me?.nickname])
  const submit = async (e) => {
    e.preventDefault()
    setStatus('saving')
    try {
      onSaved(await saveNickname(value.trim() || null))
      setStatus('saved')
    } catch (err) {
      setStatus(err.message)
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor="nickname" className={MUTED}>Leaderboard name</label>
      <input
        id="nickname"
        value={value}
        onChange={(e) => (setValue(e.target.value), setStatus(null))}
        maxLength={20}
        placeholder="Anonymous"
        className="w-40 rounded-lg border border-slate-200 dark:border-gh-border bg-transparent px-2.5 py-1.5"
      />
      <button type="submit" className={BUTTON} disabled={status === 'saving' || value.trim() === (me?.nickname || '')}>
        Save
      </button>
      {status && status !== 'saving' && (
        <span className={status === 'saved' ? 'text-green-600' : 'text-red-600'}>{status === 'saved' ? 'Saved' : status}</span>
      )}
    </form>
  )
}

function Results({ game }) {
  const [stats, setStats] = useState(null)
  const [me, setMe] = useState(null)
  const [copied, setCopied] = useState(false)

  const refresh = useCallback(() => {
    loadDailyStats(game.day).then(setStats).catch(() => {})
    loadMe().then(setMe).catch(() => {})
  }, [game.day])
  useEffect(refresh, [refresh])

  const share = async () => {
    const text = shareText(game)
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
    } catch {
      /* cancelled */
    }
  }

  const a = game.answer
  const mineKey = game.solved ? String(game.guesses.length) : 'X'
  return (
    <section className={`${CARD} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-2xl font-bold">
            {game.solved ? `Solved in ${game.guesses.length}! 🎉` : 'Not this time 🧭'}
          </p>
          <p className="mt-1">
            It was{' '}
            <Link to={`/stop/${a.n}`} className="font-semibold text-route hover:underline">
              {flag(a.cc)} {a.name}
            </Link>{' '}
            <span className={MUTED}>(stop #{num(a.n)})</span>. Your closest guess was {distanceLabel(game.bestMi)} away.
          </p>
        </div>
        <button type="button" onClick={share} className={BUTTON}>
          {copied ? 'Copied!' : 'Share result'}
        </button>
      </div>

      {stats && (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Today</h3>
            <p className={`text-sm ${MUTED}`}>
              {num(stats.finished)} {stats.finished === 1 ? 'player' : 'players'} · {stats.finished ? Math.round((stats.solved / stats.finished) * 100) : 0}% solved
              {stats.you && <> · you placed #{num(stats.you.rank)} of {num(stats.you.of)}</>}
            </p>
            <div className="mt-3">
              <Bars
                rows={['1', '2', '3', '4', '5', 'X'].map((k) => ({
                  label: k === 'X' ? 'Missed' : `${k}/${game.maxGuesses}`,
                  count: stats.distribution[k] || 0,
                  mine: k === mineKey,
                }))}
              />
            </div>
          </div>
          <div>
            <h3 className="font-semibold">Leaderboard</h3>
            <ol className="mt-2 text-sm">
              {stats.leaderboard.map((r) => (
                <li
                  key={r.rank}
                  className={`flex items-center gap-2 rounded-md px-2 py-1 ${r.you ? 'bg-route/10 font-semibold' : ''}`}
                >
                  <span className={`w-6 tabular-nums ${MUTED}`}>{r.rank}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {r.nickname || <span className={MUTED}>Anonymous</span>}
                    {r.you && ' (you)'}
                  </span>
                  <span className="tabular-nums">{r.solved ? `${r.guesses}/${game.maxGuesses}` : 'X'}</span>
                  <span className={`w-20 text-right tabular-nums ${MUTED}`}>{distanceLabel(r.bestMi)}</span>
                </li>
              ))}
            </ol>
            {stats.you && !stats.leaderboard.some((r) => r.you) && (
              <p className={`mt-1 px-2 text-sm ${MUTED}`}>You: #{num(stats.you.rank)}</p>
            )}
          </div>
        </div>
      )}

      {me && (
        <div className="mt-6 grid gap-4 border-t border-slate-100 dark:border-gh-border pt-5">
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {[
              ['Played', me.stats.played],
              ['Solved', me.stats.played ? `${Math.round((me.stats.wins / me.stats.played) * 100)}%` : '–'],
              ['Streak', me.stats.currentStreak],
              ['Best streak', me.stats.maxStreak],
            ].map(([label, value]) => (
              <div key={label}>
                <p className="text-xl font-bold tabular-nums">{value}</p>
                <p className={`text-xs ${MUTED}`}>{label}</p>
              </div>
            ))}
          </div>
          <NicknameForm me={me} onSaved={(m) => (setMe(m), refresh())} />
        </div>
      )}
    </section>
  )
}

// --- Page ----------------------------------------------------------------------

export default function DailyPage() {
  const [game, setGame] = useState(null)
  const [error, setError] = useState(null)
  const [pending, setPending] = useState(null)
  const [sending, setSending] = useState(false)
  const [view, setView] = useState('satellite')
  const now = useNow(1000)
  const resultsRef = useRef(null)
  // Set when a guess finishes the game, so the results scroll into view.
  const justFinished = useRef(false)

  const load = useCallback(() => {
    loadDaily()
      .then((g) => (setGame(g), setError(null), setPending(null), setView('satellite')))
      .catch((e) => setError(e.message))
  }, [])
  useEffect(load, [load])

  // Roll over to the new puzzle at midnight UTC.
  const msLeft = game ? Date.parse(game.endsAt) - now : null
  const rolled = useRef(false)
  useEffect(() => {
    if (msLeft == null || msLeft > -3000 || rolled.current) return
    rolled.current = true
    load()
  }, [msLeft, load])
  useEffect(() => {
    rolled.current = false
  }, [game?.day])

  const guess = async () => {
    if (!pending || sending) return
    setSending(true)
    setError(null)
    try {
      const next = await sendGuess(game.day, pending.lat, pending.lon)
      justFinished.current = next.finished
      setGame(next)
      setPending(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    if (!game?.finished || !justFinished.current) return
    justFinished.current = false
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
    resultsRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
  }, [game?.finished])

  if (!game)
    return (
      <div className={`p-8 text-center text-sm ${error ? 'text-red-600' : MUTED}`}>
        {error ? `Couldn’t load today’s puzzle: ${error}` : 'Loading today’s puzzle…'}
      </div>
    )

  const left = game.maxGuesses - game.guesses.length
  return (
    <main className="mx-auto max-w-6xl px-3 py-5 sm:px-4 sm:py-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            🧭 Guess where <span className={MUTED}>#{game.number}</span>
          </h1>
          <p className={`mt-1 text-sm ${MUTED} ${game.finished ? 'hidden' : ''}`}>
            One of the bot’s past stops, seen from above. Click the map to guess where it is: you have{' '}
            {game.maxGuesses} tries, and each miss unlocks a hint. Within {num(game.solveMi)} miles solves it.
          </p>
        </div>
        <p className={`text-sm ${MUTED}`}>
          Next puzzle in <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{hms(msLeft)}</span>
        </p>
      </div>

      {/* Once finished, the results come first, so phones don't scroll past
          everything to find them. */}
      {game.finished && (
        <div ref={resultsRef} className="mb-6 scroll-mt-4">
          <Results game={game} />
        </div>
      )}

      {/* Phones: image, map, hints (so guessing doesn't mean scrolling past
          the hints); after the reveal the map moves above the image.
          Desktop: image and hints on the left, map on the right. */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className={`lg:col-start-1 lg:row-start-1 ${game.finished ? 'max-lg:order-2' : ''}`}>
          <PuzzleImage game={game} view={view} setView={setView} />
        </div>
        <div className={`grid content-start gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 ${game.finished ? 'max-lg:order-1' : ''}`}>
          <GuessMap game={game} pending={game.finished ? null : pending} onPick={game.finished ? null : setPending} />
          {!game.finished && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={BUTTON} disabled={!pending || sending} onClick={guess}>
                {sending ? 'Guessing…' : pending ? `Guess (${left} left)` : 'Click the map to place a pin'}
              </button>
              {error && <span className="text-sm text-red-600">{error}</span>}
            </div>
          )}
          <GuessList game={game} />
        </div>
        <div className="lg:col-start-1 lg:row-start-2 max-lg:order-3">
          <Hints game={game} onShowHybrid={() => setView('hybrid')} />
        </div>
      </div>
    </main>
  )
}
