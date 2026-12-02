import { useEffect, useMemo, useRef, useState } from 'react'
import { loadColors, thumbUrl } from '../lib/data.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link, navigate } from '../lib/router.jsx'
import { useMediaQuery } from '../lib/theme.js'

const hsl = (hex) => {
  const r = parseInt(hex.slice(0, 2), 16) / 255
  const g = parseInt(hex.slice(2, 4), 16) / 255
  const b = parseInt(hex.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h
  if (max === r) h = ((g - b) / d + 6) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return { h: h * 60, s, l }
}

const isGrey = (c) => c.hsl.s < 0.1
// Hue order starting at red-orange, so the earthy browns sit together.
const hueKey = (c) => (c.hsl.h + 20) % 360

const ORDERS = {
  // A color field: columns sweep through the hues (greys like snow, cloud and
  // rock at the end), and each column runs light to dark.
  color: {
    label: '🌈 By color',
    layout: 'columns',
    sort: (cells) => [
      ...cells.filter((c) => !isGrey(c)).sort((a, b) => hueKey(a) - hueKey(b)),
      ...cells.filter(isGrey).sort((a, b) => a.hsl.l - b.hsl.l),
    ],
  },
  // Oldest first, row by row: regions and seasons show up as runs of color.
  time: { label: '🕰️ By date', layout: 'rows', sort: (cells) => cells },
}

/** Every stop as one square of its image's average color. */
export default function ColorMosaic({ journey }) {
  const [data, setData] = useState(null)
  const [order, setOrder] = useState('color')
  const [hover, setHover] = useState(null) // { i, x, y }
  const wrap = useRef(null)
  const canvas = useRef(null)
  const [width, setWidth] = useState(0)
  const coarse = useMediaQuery('(pointer: coarse)')

  useEffect(() => {
    loadColors().then(setData)
  }, [])
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [data])

  const byN = useMemo(() => new Map(journey.stops.map((s) => [s.n, s])), [journey])
  const cells = useMemo(() => {
    if (!data) return []
    const base = data.colors.filter(([n]) => byN.has(n)).map(([n, hex]) => ({ n, hex, hsl: hsl(hex) }))
    return ORDERS[order].sort(base)
  }, [data, order, byN])

  const cell = width < 640 ? 6 : 9
  const cols = Math.max(1, Math.floor(width / cell))
  const rows = Math.ceil(cells.length / cols)
  const byColumns = ORDERS[order].layout === 'columns'
  // Position of the i-th cell, and back. Columns: fill each column top to
  // bottom (sorted light to dark within it).
  const columns = useMemo(() => {
    if (!byColumns) return null
    const out = []
    for (let c = 0; c * rows < cells.length; c++) {
      out.push(cells.slice(c * rows, (c + 1) * rows).sort((a, b) => b.hsl.l - a.hsl.l))
    }
    return out
  }, [byColumns, cells, rows])
  const cellAt = (col, row) => (byColumns ? columns?.[col]?.[row] : cells[row * cols + col])

  useEffect(() => {
    const c = canvas.current
    if (!c || !width) return
    const dpr = devicePixelRatio || 1
    c.width = cols * cell * dpr
    c.height = rows * cell * dpr
    const ctx = c.getContext('2d')
    ctx.scale(dpr, dpr)
    if (byColumns) {
      columns.forEach((col, c) =>
        col.forEach((p, r) => {
          ctx.fillStyle = `#${p.hex}`
          ctx.fillRect(c * cell, r * cell, cell, cell)
        })
      )
    } else {
      cells.forEach((p, i) => {
        ctx.fillStyle = `#${p.hex}`
        ctx.fillRect((i % cols) * cell, Math.floor(i / cols) * cell, cell, cell)
      })
    }
  }, [cells, cols, rows, cell, width, byColumns, columns])

  const at = (e) => {
    const r = canvas.current.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const c = cellAt(Math.floor(x / cell), Math.floor(y / cell))
    return c && x >= 0 && x < cols * cell ? { c, x, y } : null
  }

  if (!data) return <p className="py-10 text-center text-sm text-slate-500">Loading colors…</p>
  const h = hover && byN.get(hover.c.n)
  const currentN = journey.stops.at(-1).n
  const stopPath = (n) => (n === currentN ? '/' : `/stop/${n}`)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface p-0.5">
          {Object.entries(ORDERS).map(([k, o]) => (
            <button
              key={k}
              type="button"
              onClick={() => setOrder(k)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                order === k ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-gh-muted hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500 dark:text-gh-muted">
          {num(cells.length)} stops, one square each: the average color of its satellite view.{' '}
          {coarse ? 'Tap' : 'Hover'} to see one.
        </span>
      </div>
      <div ref={wrap} className="relative">
        <canvas
          ref={canvas}
          style={{ width: cols * cell, height: rows * cell }}
          className="block cursor-pointer rounded-lg"
          onPointerMove={(e) => e.pointerType === 'mouse' && setHover(at(e))}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
          onClick={(e) => {
            const hit = at(e)
            if (!hit) return
            if (coarse) setHover(hit)
            else navigate(stopPath(hit.c.n))
          }}
          role="img"
          aria-label={`Mosaic of ${cells.length} stops colored by their satellite imagery`}
        />
        {h && (
          <div
            className="absolute z-10 w-44 overflow-hidden rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface shadow-lg"
            style={{
              left: Math.min(Math.max(0, hover.x - 88), cols * cell - 176),
              top: hover.y + 14 + 230 > rows * cell ? Math.max(0, hover.y - 244) : hover.y + 14,
              pointerEvents: coarse ? 'auto' : 'none',
            }}
          >
            <img src={thumbUrl(journey, h.n)} alt="" className="aspect-square w-full object-cover" />
            <div className="p-2 text-xs">
              <div className="truncate font-semibold">
                {h.name} {flag(h.cc)}
              </div>
              <div className="text-slate-500 dark:text-gh-muted">
                #{num(h.n)} · {dateLabel(h.t)}
              </div>
              {coarse && (
                <Link to={stopPath(h.n)} className="mt-1 block font-medium text-sky-700 dark:text-sky-400">
                  Open stop →
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
