import { nextStopStatus, useNow } from '../lib/schedule.js'

const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Small pill: "⏳ Next stop in 18:04", or "🛬 Next stop arriving…". */
export default function NextStop({ latestT, className = '', style }) {
  const now = useNow(1000)
  const status = nextStopStatus(latestT, now)
  return (
    <div
      className={`rounded-lg border border-slate-200 dark:border-gh-border bg-white/95 dark:bg-gh-surface/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur ${className}`}
      style={style}
      title="The bot posts a new stop every hour, at 45 minutes past"
    >
      {status.arriving ? (
        <span>
          <span aria-hidden="true">🛬</span> Next stop arriving…
        </span>
      ) : (
        <span>
          <span aria-hidden="true">⏳</span> Next stop in{' '}
          <span className="font-semibold tabular-nums">{mmss(status.ms)}</span>
        </span>
      )}
    </div>
  )
}
