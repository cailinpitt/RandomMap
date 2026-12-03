import { useEffect, useRef, useState } from 'react'
import { num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { nextStopStatus, useNow } from '../lib/schedule.js'

const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const FRESH_MS = 5 * 60 * 1000

/**
 * Header chip: "⏳ Next stop in 18:04", then "🛬 Arriving…" until it shows
 * up, then "✨ New stop" for a few minutes if it arrived while the page was
 * open. Links to the journey. Phones get the short form.
 */
export default function NextStop({ latest }) {
  const now = useNow(1000)
  const status = nextStopStatus(latest.t, now)

  // Remember when a stop arrives after the page loaded.
  const firstN = useRef(latest.n)
  const [arrivedAt, setArrivedAt] = useState(null)
  useEffect(() => {
    if (latest.n !== firstN.current) setArrivedAt(Date.now())
  }, [latest.n])
  const fresh = arrivedAt && now - arrivedAt < FRESH_MS

  let icon, long, short
  if (fresh) {
    icon = '✨'
    long = <>New stop: <span className="font-semibold">#{num(latest.n)}</span></>
    short = 'New stop'
  } else if (status.arriving) {
    icon = '🛬'
    long = 'Next stop arriving…'
    short = 'Arriving…'
  } else {
    const t = <span className="font-semibold tabular-nums">{mmss(status.ms)}</span>
    icon = '⏳'
    long = <>Next stop in {t}</>
    short = t
  }

  return (
    <Link
      to="/"
      title="The bot posts a new stop every hour, at 45 minutes past"
      className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition-colors ${
        fresh
          ? 'border-route/40 bg-route/10 text-route'
          : 'border-slate-200 dark:border-gh-border text-slate-600 dark:text-gh-muted hover:border-slate-400 dark:hover:border-slate-500'
      }`}
    >
      <span aria-hidden="true">{icon}</span> <span className="sm:hidden">{short}</span>
      <span className="max-sm:hidden">{long}</span>
    </Link>
  )
}
