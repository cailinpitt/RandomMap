import { useEffect, useMemo, useRef, useState } from 'react'
import { dateTimeLabel, flag, num } from '../lib/format.js'
import { navigate } from '../lib/router.jsx'

const H = 180
const PAD = { top: 12, right: 12, bottom: 24, left: 44 }

/** Round tick values covering [min, max], first and last ticks outside the data. */
const niceTicks = (min, max, count = 5) => {
  const span = max - min || 1
  const step0 = span / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0)
  const ticks = []
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + 1e-9; v += step) {
    ticks.push(Math.round(v * 100) / 100 || 0) // `|| 0` turns -0 into 0
  }
  return ticks
}

/**
 * Single-series line over time: `points` are { t, y, stop }. Hover shows a
 * crosshair and tooltip; click opens that stop. `refLine` draws one labelled
 * reference value (e.g. freezing).
 */
export default function LineChart({ points, format, label, refLine, currentN }) {
  const wrap = useRef(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState(null)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.floor(e.contentRect.width))))
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [])

  const { x, y, yTicks, xTicks, path } = useMemo(() => {
    const ts = points.map((p) => p.t)
    const ys = points.map((p) => p.y)
    if (refLine) ys.push(refLine.value)
    const t0 = Math.min(...ts)
    const t1 = Math.max(...ts)
    const ticks = niceTicks(Math.min(...ys), Math.max(...ys))
    const y0 = ticks[0]
    const y1 = ticks.at(-1)
    const x = (t) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * (width - PAD.left - PAD.right)
    const y = (v) => PAD.top + (1 - (v - y0) / (y1 - y0 || 1)) * (H - PAD.top - PAD.bottom)
    const days = Math.max(1, (t1 - t0) / 86400)
    const xTicks = []
    const step = Math.max(1, Math.ceil(days / Math.max(2, Math.floor(width / 110)))) * 86400
    for (let t = Math.ceil(t0 / 86400) * 86400; t <= t1; t += step) xTicks.push(t)
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join('')
    return { x, y, yTicks: ticks, xTicks, path }
  }, [points, width, refLine])

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const mx = e.clientX - r.left
    let best = null
    for (const p of points) if (!best || Math.abs(x(p.t) - mx) < Math.abs(x(best.t) - mx)) best = p
    setHover(best)
  }
  const day = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  return (
    <figure ref={wrap} className="relative">
      <svg
        width={width}
        height={H}
        className="block cursor-crosshair touch-pan-y"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={() => hover && navigate(hover.stop.n === currentN ? '/' : `/stop/${hover.stop.n}`)}
        role="img"
        aria-label={label}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-slate-200 dark:stroke-gh-border" strokeWidth="1" />
            <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-slate-500 dark:fill-gh-muted text-[10px] tabular-nums">
              {format(v)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="fill-slate-500 dark:fill-gh-muted text-[10px]">
            {day(t)}
          </text>
        ))}
        {refLine && (
          <g>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(refLine.value)}
              y2={y(refLine.value)}
              className="stroke-sky-500/70"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <text x={width - PAD.right} y={y(refLine.value) - 4} textAnchor="end" className="fill-slate-500 dark:fill-gh-muted text-[10px]">
              {refLine.label}
            </text>
          </g>
        )}
        <path d={path} fill="none" stroke="#d9480f" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover && (
          <g pointerEvents="none">
            <line x1={x(hover.t)} x2={x(hover.t)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1" />
            <circle cx={x(hover.t)} cy={y(hover.y)} r="4.5" fill="#d9480f" className="stroke-white dark:stroke-gh-surface" strokeWidth="2" />
          </g>
        )}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 w-52 rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: Math.min(Math.max(0, x(hover.t) - 104), width - 208), top: -8, transform: 'translateY(-100%)' }}
        >
          <div className="font-semibold tabular-nums">{format(hover.y)}</div>
          <div className="truncate">
            #{num(hover.stop.n)} · {hover.stop.name} {flag(hover.stop.cc)}
          </div>
          <div className="text-slate-500 dark:text-gh-muted">{dateTimeLabel(hover.t)}</div>
        </div>
      )}
    </figure>
  )
}
