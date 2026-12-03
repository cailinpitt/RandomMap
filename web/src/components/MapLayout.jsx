import { useEffect, useMemo, useRef, useState } from 'react'
import { distanceLabel, milesBetween } from '../lib/format.js'
import { navigate } from '../lib/router.jsx'
import { useMediaQuery } from '../lib/theme.js'
import JourneyMap from './JourneyMap.jsx'
import ReplayControl, { useReplay } from './Replay.jsx'
import StopPanel from './StopPanel.jsx'

const PANEL_W = 440

/**
 * "Near me": ask the browser for your location and find the closest stop.
 * Everything happens in the page; the location is never sent anywhere.
 */
function useNearMe(stops) {
  const [state, setState] = useState({ status: 'idle' })
  const locate = () => {
    if (!navigator.geolocation) {
      setState({ status: 'error', message: 'Your browser can’t share its location.' })
      return
    }
    setState({ status: 'locating' })
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const me = { lat: coords.latitude, lon: coords.longitude }
        let best = null
        let bestMi = Infinity
        for (const s of stops) {
          const mi = milesBetween(me, s)
          if (mi < bestMi) {
            bestMi = mi
            best = s
          }
        }
        setState({ status: 'found', nearMe: { ...me, n: best.n, mi: bestMi } })
        navigate(`/stop/${best.n}`)
      },
      (err) =>
        setState({
          status: 'error',
          message:
            err.code === err.PERMISSION_DENIED
              ? 'Location access was blocked. Allow it in your browser to find your closest stop.'
              : 'Couldn’t get your location. Try again in a moment.',
        }),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }
    )
  }
  return { ...state, locate, clear: () => setState({ status: 'idle' }) }
}

/**
 * A new stop that arrived while you were looking at an older one: offer to
 * jump to it. (On the home page the map just moves there.)
 */
function useArrival(current, selected) {
  const seen = useRef(current.n)
  const [arrival, setArrival] = useState(null)
  useEffect(() => {
    if (current.n === seen.current) return
    seen.current = current.n
    setArrival(selected.n === current.n ? null : current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.n])
  useEffect(() => {
    if (arrival && selected.n === arrival.n) setArrival(null)
  }, [selected.n, arrival])
  return [arrival, () => setArrival(null)]
}

/** A boolean remembered in localStorage. */
function useStoredToggle(key, initial) {
  const [on, setOn] = useState(() => {
    const v = localStorage.getItem(key)
    return v === null ? initial : v === '1'
  })
  const toggle = () =>
    setOn((v) => {
      localStorage.setItem(key, v ? '0' : '1')
      return !v
    })
  return [on, toggle]
}

function MapToggle({ on, onClick, emoji, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={`grid h-[30px] w-[30px] place-items-center text-base transition-colors ${
        on ? 'bg-slate-100 dark:bg-gh-subtle' : 'opacity-60 hover:opacity-100'
      }`}
    >
      <span aria-hidden="true">{emoji}</span>
    </button>
  )
}

/** The map plus its floating controls (near-me button and its note). */
function MapArea({ journey, selected, padding, near, cooperative, toastLeft, pillRight = 10 }) {
  const current = journey.stops.at(-1)
  const replay = useReplay()
  const [globe, toggleGlobe] = useStoredToggle('mapGlobe', false)
  const [night, toggleNight] = useStoredToggle('mapNight', true)
  const [arrival, dismissArrival] = useArrival(current, selected)
  const surprise = () => {
    const pool = journey.stops.filter((s) => s.n !== selected.n)
    const pick = pool[Math.floor(Math.random() * pool.length)]
    navigate(pick.n === current.n ? '/' : `/stop/${pick.n}`)
  }
  return (
    <>
      <JourneyMap
        stops={journey.stops}
        selected={selected}
        padding={padding}
        nearMe={near.nearMe}
        cooperative={cooperative}
        replay={replay.replay}
        globe={globe}
        night={night}
        onSelect={(sn) => navigate(sn === current.n ? '/' : `/stop/${sn}`)}
      />
      <div
        className="absolute top-[10px] z-10 flex flex-col divide-y divide-slate-200 dark:divide-gh-border overflow-hidden rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface shadow-sm"
        style={{ right: pillRight }}
      >
        <MapToggle on={globe} onClick={toggleGlobe} emoji="🌐" label={globe ? 'Show a flat map' : 'Show a globe'} />
        <MapToggle on={night} onClick={toggleNight} emoji="🌗" label={night ? 'Hide day and night' : 'Show day and night'} />
      </div>
      <button
        type="button"
        onClick={near.locate}
        disabled={near.status === 'locating'}
        className="absolute left-[10px] top-[84px] z-10 rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface px-2.5 py-1.5 text-sm font-medium shadow-sm hover:bg-slate-50 dark:hover:bg-gh-subtle disabled:opacity-60 transition-colors"
        title="Find the stop closest to you (your location stays on your device)"
      >
        <span aria-hidden="true">📍</span> {near.status === 'locating' ? 'Locating…' : 'Near me'}
      </button>
      <button
        type="button"
        onClick={surprise}
        className="absolute left-[10px] top-[124px] z-10 rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface px-2.5 py-1.5 text-sm font-medium shadow-sm hover:bg-slate-50 dark:hover:bg-gh-subtle transition-colors"
        title="Jump to a random stop from the whole journey"
      >
        <span aria-hidden="true">🎲</span> Surprise me
      </button>
      {/* Leave room on the right for the map's attribution button. */}
      <ReplayControl stops={journey.stops} state={replay} style={{ maxWidth: `calc(100% - ${pillRight + 50}px)`, width: replay.replay ? 360 : undefined }} />

      {arrival && near.status === 'idle' && (
        <div
          className="absolute top-3 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-slate-200 dark:border-gh-border bg-white/95 dark:bg-gh-surface/95 px-3.5 py-2 text-sm shadow-lg backdrop-blur"
          style={{ left: toastLeft }}
          role="status"
        >
          <span className="truncate">
            <span aria-hidden="true">✨</span> New stop: <strong>{arrival.name}</strong>
          </span>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="shrink-0 font-medium text-sky-700 dark:text-sky-400 hover:underline"
          >
            See it →
          </button>
          <button
            type="button"
            onClick={dismissArrival}
            aria-label="Dismiss"
            className="rounded px-1 text-slate-500 hover:text-slate-900 dark:text-gh-muted dark:hover:text-slate-100"
          >
            ✕
          </button>
        </div>
      )}
      {(near.status === 'found' || near.status === 'error') && (
        <div
          className="absolute top-3 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-slate-200 dark:border-gh-border bg-white/95 dark:bg-gh-surface/95 px-3.5 py-2 text-sm shadow-lg backdrop-blur"
          style={{ left: toastLeft }}
          role="status"
        >
          {near.status === 'found' ? (
            <span>
              📍 Closest stop: <strong>{distanceLabel(near.nearMe.mi)}</strong> away
            </span>
          ) : (
            <span className="text-red-700 dark:text-red-400">{near.message}</span>
          )}
          <button
            type="button"
            onClick={near.clear}
            aria-label="Dismiss"
            className="rounded px-1 text-slate-500 hover:text-slate-900 dark:text-gh-muted dark:hover:text-slate-100"
          >
            ✕
          </button>
        </div>
      )}
    </>
  )
}

const DESKTOP_PADDING = { right: PANEL_W }
const PHONE_PADDING = {}

/**
 * Map + stop details. Desktop: full-height map with the details in a side
 * panel. Phones: the same pieces stacked, with the map on top and the details
 * below as an ordinary scrolling page.
 */
export default function MapLayout({ journey, n }) {
  const desktop = useMediaQuery('(min-width: 1024px)')
  const current = journey.stops.at(-1)
  const selected = journey.stops.find((s) => s.n === n) || current
  const isCurrent = selected.n === current.n
  const near = useNearMe(journey.stops)
  const panel = <StopPanel n={selected.n} isCurrent={isCurrent} journey={journey} />

  const padding = useMemo(() => (desktop ? DESKTOP_PADDING : PHONE_PADDING), [desktop])

  // ← / → step through the journey.
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
      if (!step) return
      const idx = journey.stops.findIndex((s) => s.n === selected.n)
      const to = journey.stops[idx + step]
      if (!to) return
      e.preventDefault()
      navigate(to.n === current.n ? '/' : `/stop/${to.n}`)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [journey, selected.n, current.n])

  if (desktop) {
    return (
      <div className="relative h-[calc(100dvh-3.5rem)] overflow-hidden">
        <MapArea
          journey={journey}
          selected={selected}
          padding={padding}
          near={near}
          toastLeft={`calc((100% - ${PANEL_W}px) / 2)`}
          pillRight={PANEL_W + 10}
        />
        <aside
          className="absolute right-0 top-0 bottom-0 z-10 overflow-y-auto border-l border-slate-200 dark:border-gh-border bg-white/95 dark:bg-gh-surface/95 backdrop-blur"
          style={{ width: PANEL_W }}
        >
          {panel}
        </aside>
      </div>
    )
  }

  return (
    <div>
      <div className="relative h-[48dvh] min-h-[300px] border-b border-slate-200 dark:border-gh-border">
        <MapArea journey={journey} selected={selected} padding={padding} near={near} cooperative toastLeft="50%" />
      </div>
      <main className="bg-white dark:bg-gh-surface pb-[env(safe-area-inset-bottom)]">{panel}</main>
    </div>
  )
}
