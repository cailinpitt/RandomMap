import { useEffect, useRef, useState } from 'react'
import { dateTimeLabel, flag, num } from '../lib/format.js'

const DAY = 24 * 60 * 60

/** Replay ranges: which stops, and how long the replay runs (seconds). */
const rangesFor = (stops) => {
  const latest = stops.at(-1).t
  const since = (secs) => stops.filter((s) => s.t > latest - secs)
  return [
    { key: 'day', label: 'Last 24 hours', stops: since(DAY), seconds: 12 },
    { key: 'week', label: 'Last week', stops: since(7 * DAY), seconds: 30 },
    { key: 'all', label: `Everything · ${num(stops.length)} stops`, stops, seconds: 75 },
  ].filter((r) => r.stops.length > 1)
}

/**
 * Replay state and its animation loop. Returns { replay, start, stop, toggle }
 * where replay = { stops, i, playing, label } or null.
 */
export function useReplay() {
  const [replay, setReplay] = useState(null)
  const raf = useRef(0)

  useEffect(() => {
    if (!replay?.playing) return
    const rate = (replay.stops.length - 1) / replay.seconds // stops per second
    let last = performance.now()
    const tick = (now) => {
      // A frame's timestamp can be slightly before `last`; never step back.
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      setReplay((r) => {
        if (!r?.playing) return r
        const pos = Math.max(0, Math.min(r.stops.length - 1, r.pos + rate * dt))
        return { ...r, pos, i: Math.floor(pos), playing: pos < r.stops.length - 1 }
      })
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [replay?.playing, replay?.stops, replay?.seconds])

  return {
    replay,
    start: (range) => setReplay({ ...range, pos: 0, i: 0, playing: true }),
    stop: () => setReplay(null),
    toggle: () =>
      setReplay((r) =>
        r && (r.playing ? { ...r, playing: false } : r.i >= r.stops.length - 1 ? { ...r, pos: 0, i: 0, playing: true } : { ...r, playing: true })
      ),
  }
}

const BOX =
  'rounded-lg border border-slate-200 dark:border-gh-border bg-white/95 dark:bg-gh-surface/95 shadow-sm backdrop-blur'

/** "▶️ Replay" button with its range menu, or the player while replaying. */
export default function ReplayControl({ stops, state, style }) {
  const [menu, setMenu] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!menu) return
    const close = (e) => !ref.current?.contains(e.target) && setMenu(false)
    addEventListener('pointerdown', close)
    return () => removeEventListener('pointerdown', close)
  }, [menu])

  const { replay, start, stop, toggle } = state
  if (replay) {
    const s = replay.stops[replay.i]
    const done = replay.i >= replay.stops.length - 1
    return (
      <div className={`absolute bottom-[10px] left-[10px] z-10 flex items-center gap-2 px-2 py-1.5 ${BOX}`} style={style}>
        <button
          type="button"
          onClick={toggle}
          className="shrink-0 rounded-md px-1.5 py-0.5 text-sm hover:bg-slate-100 dark:hover:bg-gh-subtle"
          aria-label={replay.playing ? 'Pause' : done ? 'Play again' : 'Play'}
        >
          {replay.playing ? '⏸️' : done ? '🔁' : '▶️'}
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs">
            <span className="font-semibold tabular-nums">#{num(s.n)}</span> {s.name} {flag(s.cc)}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-gh-subtle">
              <div className="h-full bg-route" style={{ width: `${(replay.i / (replay.stops.length - 1)) * 100}%` }} />
            </div>
            <span className="shrink-0 text-[10px] tabular-nums text-slate-500 dark:text-gh-muted">{dateTimeLabel(s.t)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={stop}
          className="shrink-0 rounded-md px-1.5 py-0.5 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-gh-muted dark:hover:bg-gh-subtle dark:hover:text-slate-100"
          aria-label="Close replay"
        >
          ✕
        </button>
      </div>
    )
  }

  return (
    <div ref={ref} className="absolute bottom-[10px] left-[10px] z-10">
      {menu && (
        <div role="menu" className={`absolute bottom-full left-0 mb-1.5 w-56 p-1 ${BOX} shadow-lg`}>
          {rangesFor(stops).map((r) => (
            <button
              key={r.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false)
                start(r)
              }}
              className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-gh-subtle"
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setMenu(!menu)}
        aria-expanded={menu}
        aria-haspopup="menu"
        className={`px-2.5 py-1.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-gh-subtle transition-colors ${BOX}`}
        title="Watch the journey play back"
      >
        <span aria-hidden="true">▶️</span> Replay
      </button>
    </div>
  )
}
