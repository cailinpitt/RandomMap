import { useEffect, useMemo, useRef, useState } from 'react'
import { countryPath, loadStop, statePath, thumbUrl } from '../lib/data.js'
import { stateEmoji } from '../lib/states.js'
import { dateLabel, dateTimeLabel, distanceLabel, flag, LEG_EMOJI, milesBetween, num, RECENT_DOTS, timeAgo } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { useNow } from '../lib/schedule.js'
import Lightbox from './Lightbox.jsx'

const IMAGE_TABS = {
  satellite: { emoji: '🛰️', label: 'Satellite' },
  hybrid: { emoji: '🏷️', label: 'Labels' },
  locator: { emoji: '📍', label: 'Where' },
  street: { emoji: '🚶', label: 'Street' },
}

const LEADING_EMOJI = /^((?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*))\s*/u
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Regional_Indicator}️‍\s]+$/u

/**
 * The post as lines of segments ({ text, uri? }), using the post's link
 * facets (UTF-8 byte ranges) so links like "📖 About Wright, Wyoming" work.
 */
const richLines = (text, links = []) => {
  const bytes = new TextEncoder().encode(text)
  const dec = new TextDecoder()
  const segs = []
  let pos = 0
  for (const l of [...links].sort((a, b) => a.start - b.start)) {
    if (l.start < pos || l.end > bytes.length) continue
    if (l.start > pos) segs.push({ text: dec.decode(bytes.slice(pos, l.start)) })
    segs.push({ text: dec.decode(bytes.slice(l.start, l.end)), uri: l.uri })
    pos = l.end
  }
  if (pos < bytes.length) segs.push({ text: dec.decode(bytes.slice(pos)) })

  // Split segments on newlines into lines.
  const lines = [[]]
  for (const seg of segs) {
    seg.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([])
      if (part) lines[lines.length - 1].push({ ...seg, text: part })
    })
  }
  return lines
    .map((line) => line.filter((s) => s.text))
    .filter((line) => line.some((s) => s.text.trim()))
}

/**
 * Split a post into headline, context lines (each with its leading emoji as
 * an icon, and any links kept) and the trailing emoji "flavor" line. The
 * coordinates line is skipped; the panel shows them separately.
 */
const parsePost = (text, links) => {
  if (!text) return { headline: null, lines: [], flavor: null }
  const [headline, , ...rest] = richLines(text, links)
  const lines = []
  let flavor = null
  for (const segs of rest) {
    const plain = segs.map((s) => s.text).join('').trim()
    if (EMOJI_ONLY.test(plain)) {
      flavor = plain
      continue
    }
    // Peel the leading emoji off the first segment to use as the icon.
    const first = { ...segs[0], text: segs[0].text.trimStart() }
    const m = first.text.match(LEADING_EMOJI)
    if (m) first.text = first.text.slice(m[0].length)
    lines.push({ icon: m ? m[1] : '•', key: plain, segs: [first, ...segs.slice(1)].filter((s) => s.text) })
  }
  return { headline: headline?.map((s) => s.text).join('').trim(), lines, flavor }
}

function SectionTitle({ children }) {
  return (
    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted mb-2">{children}</h3>
  )
}

function ImageViewer({ images }) {
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const touch = useRef(null)
  useEffect(() => {
    setActive(0)
    setOpen(false)
  }, [images])
  if (!images?.length) {
    return (
      <div className="aspect-square rounded-xl border border-dashed border-slate-300 dark:border-gh-border grid place-items-center text-sm text-slate-400">
        No images for this stop
      </div>
    )
  }
  const img = images[Math.min(active, images.length - 1)]
  // Swipe left/right on the main image to change images (phones).
  const onTouchStart = (e) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e) => {
    const start = touch.current
    touch.current = null
    if (!start || images.length < 2) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(t.clientY - start.y) * 1.5) return
    setActive((a) => (a + (dx < 0 ? 1 : -1) + images.length) % images.length)
  }
  return (
    <div>
      <a
        href={img.full}
        target="_blank"
        rel="noreferrer"
        className="relative block cursor-zoom-in"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onClick={(e) => {
          // Cmd/Ctrl/middle-click still open a new tab.
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          setOpen(true)
        }}
      >
        <img
          key={img.full}
          src={img.full}
          alt={img.alt || ''}
          className="aspect-square w-full rounded-xl object-cover bg-slate-200 dark:bg-gh-subtle border border-slate-200 dark:border-gh-border"
        />
        {images.length > 1 && (
          <span className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 sm:hidden" aria-hidden="true">
            {images.map((im, i) => (
              <span key={im.thumb} className={`h-1.5 w-1.5 rounded-full ${i === active ? 'bg-white' : 'bg-white/50'}`} />
            ))}
          </span>
        )}
      </a>
      {images.length > 1 && (
        <div className="mt-2 grid grid-cols-4 gap-2">
          {images.map((im, i) => {
            const tab = IMAGE_TABS[im.kind] || { emoji: '🖼️', label: 'Image' }
            return (
              <button
                key={im.thumb}
                type="button"
                onClick={() => setActive(i)}
                className={`group relative overflow-hidden rounded-lg border text-left transition ${
                  i === active
                    ? 'border-route ring-2 ring-route/30'
                    : 'border-slate-200 dark:border-gh-border hover:border-slate-400 dark:hover:border-slate-500'
                }`}
              >
                <img src={im.thumb} alt="" className="aspect-square w-full object-cover bg-slate-200 dark:bg-gh-subtle" />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-4 text-[11px] font-medium text-white">
                  {tab.emoji} {tab.label}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {open && (
        <Lightbox
          images={images}
          index={Math.min(active, images.length - 1)}
          onIndex={setActive}
          onClose={() => setOpen(false)}
          labels={images.map((im) => {
            const tab = IMAGE_TABS[im.kind]
            return tab ? `${tab.emoji} ${tab.label}` : ''
          })}
        />
      )}
    </div>
  )
}

// Caption for a video reply: its first line (e.g. "🎬 Zooming in from orbit",
// "🕰️ Then and now: 2011 → 2025"); any further lines are the imagery credit.
const videoCaption = (v) => {
  const [title, ...rest] = v.text.split('\n')
  return { title, credit: rest.join(' ').trim() }
}

function Videos({ videos }) {
  if (!videos?.length) return null
  return (
    <section className="space-y-4">
      {videos.map((v) => {
        const { title, credit } = videoCaption(v)
        return (
          <figure key={v.mp4}>
            <figcaption className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</figcaption>
            <video
              src={v.mp4}
              poster={v.poster || undefined}
              controls
              playsInline
              muted
              loop
              preload="metadata"
              aria-label={v.alt || title}
              className="w-full rounded-xl border border-slate-200 dark:border-gh-border bg-black"
              style={v.w && v.h ? { aspectRatio: `${v.w} / ${v.h}` } : undefined}
            />
            {credit && <p className="mt-1.5 text-[11px] text-slate-500 dark:text-gh-muted">{credit}</p>}
          </figure>
        )
      })}
    </section>
  )
}

function RecentJourney({ stops, currentN }) {
  const recent = stops.slice(-8).reverse()
  return (
    <section>
      <SectionTitle>Recent journey</SectionTitle>
      <ol className="space-y-1">
        {recent.map((s, i) => (
          <li key={s.n}>
            <Link
              to={s.n === currentN ? '/' : `/stop/${s.n}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 -mx-2 hover:bg-slate-100 dark:hover:bg-gh-subtle transition-colors"
            >
              <span aria-hidden="true">{RECENT_DOTS[i]}</span>
              <span className="min-w-0 flex-1 truncate text-sm">
                {s.name} <span aria-hidden="true">{flag(s.cc)}</span>
              </span>
              <span className="shrink-0 text-xs text-slate-500 dark:text-gh-muted">
                {LEG_EMOJI[s.leg]} {timeAgo(s.t)}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Small thumbnail tiles linking to stops. */
function ThumbRow({ items, journey, cols = 3 }) {
  const currentN = journey.stops.at(-1).n
  return (
    <ul className={`grid gap-2 ${cols === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
      {items.map(({ stop: s, label }) => (
        <li key={s.n}>
          <Link
            to={s.n === currentN ? '/' : `/stop/${s.n}`}
            className="group block overflow-hidden rounded-lg border border-slate-200 dark:border-gh-border bg-slate-100 dark:bg-gh-subtle"
          >
            <img
              src={thumbUrl(journey, s.n)}
              alt={`Satellite view of stop #${s.n}, ${s.name}`}
              loading="lazy"
              className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <span className="block px-1.5 py-1">
              {label && <span className="block text-[10px] font-semibold uppercase tracking-wide text-route">{label}</span>}
              <span className="block truncate text-[11px] text-slate-600 dark:text-gh-muted">
                {s.name} {flag(s.cc)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

const DAY = 86400
const ON_THIS_DAY = [
  ['1 week ago', 7 * DAY],
  ['1 month ago', 30 * DAY],
  ['3 months ago', 91 * DAY],
  ['6 months ago', 182 * DAY],
  ['1 year ago', 365 * DAY],
]

/** What the bot saw this time a week, a month… ago. */
function OnThisDay({ stop, journey }) {
  const items = useMemo(() => {
    const out = []
    for (const [label, ago] of ON_THIS_DAY) {
      const target = stop.t - ago
      // Nearest stop to that moment, if the journey reaches back that far.
      let best = null
      for (const s of journey.stops) {
        if (Math.abs(s.t - target) < Math.abs((best?.t ?? Infinity) - target)) best = s
      }
      if (best && Math.abs(best.t - target) < 3 * 3600) out.push({ stop: best, label })
    }
    return out
  }, [stop, journey])
  if (!items.length) return null
  return (
    <section>
      <SectionTitle>
        <span aria-hidden="true">🗓️</span> On this day
      </SectionTitle>
      <ThumbRow items={items.slice(0, 4)} journey={journey} cols={4} />
    </section>
  )
}

/** Stops whose satellite images look like this one (color and texture). */
function Lookalikes({ ns, journey }) {
  const byN = useMemo(() => new Map(journey.stops.map((s) => [s.n, s])), [journey])
  const items = (ns || []).map((n) => byN.get(n)).filter(Boolean).map((stop) => ({ stop }))
  if (!items.length) return null
  return (
    <section>
      <SectionTitle>
        <span aria-hidden="true">👯</span> Lookalikes
      </SectionTitle>
      <ThumbRow items={items} journey={journey} />
    </section>
  )
}

const NEARBY_MI = 150
// Stops this close in the journey are the same walk, not a return visit.
const SAME_WALK = 6

/** Other times the bot passed close to this stop. */
function BeenHereBefore({ stop, stops, currentN }) {
  const nearby = useMemo(() => {
    const out = []
    for (const s of stops) {
      if (Math.abs(s.n - stop.n) <= SAME_WALK) continue
      const mi = milesBetween(stop, s)
      if (mi <= NEARBY_MI) out.push({ ...s, mi })
    }
    return out.sort((a, b) => a.mi - b.mi).slice(0, 5)
  }, [stop, stops])
  if (!nearby.length) return null
  return (
    <section>
      <SectionTitle>
        <span aria-hidden="true">🔁</span> Been near here before
      </SectionTitle>
      <ol className="space-y-1">
        {nearby.map((s) => (
          <li key={s.n}>
            <Link
              to={s.n === currentN ? '/' : `/stop/${s.n}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 -mx-2 hover:bg-slate-100 dark:hover:bg-gh-subtle transition-colors"
            >
              <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500 dark:text-gh-muted">#{num(s.n)}</span>
              <span className="min-w-0 flex-1 truncate text-sm">
                {s.name} <span aria-hidden="true">{flag(s.cc)}</span>
              </span>
              <span className="shrink-0 text-xs text-slate-500 dark:text-gh-muted">
                {distanceLabel(s.mi)} · {dateLabel(s.t)}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Share this stop: the phone's share sheet, or copy the link. */
function ShareButton({ n, title }) {
  const [copied, setCopied] = useState(false)
  const share = async () => {
    const url = `${location.origin}/stop/${n}`
    if (navigator.share) {
      try {
        await navigator.share({ title: `${title} · RandomMap`, url })
      } catch {
        // Cancelled.
      }
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      prompt('Copy this link:', url)
    }
  }
  return (
    <button
      type="button"
      onClick={share}
      className="text-xs font-medium text-slate-500 dark:text-gh-muted hover:text-route transition-colors"
    >
      <span aria-hidden="true">🔗</span> {copied ? 'Link copied' : 'Share'}
    </button>
  )
}

/** Details for one stop. `isCurrent` = the bot's latest stop. */
export default function StopPanel({ n, isCurrent, journey }) {
  const [stop, setStop] = useState(null)
  const [error, setError] = useState(null)
  const now = useNow(30 * 1000) // keeps "12 min ago" current

  useEffect(() => {
    let live = true
    setError(null)
    loadStop(n)
      .then((s) => live && setStop(s))
      .catch((e) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [n, journey])

  if (error) return <p className="p-5 text-sm text-red-600">Couldn’t load stop #{n}: {error}</p>
  if (!stop || stop.n !== n) {
    return (
      <div className="p-5 space-y-3 animate-pulse">
        <div className="h-3 w-24 rounded bg-slate-200 dark:bg-gh-subtle" />
        <div className="h-6 w-3/4 rounded bg-slate-200 dark:bg-gh-subtle" />
        <div className="aspect-square rounded-xl bg-slate-200 dark:bg-gh-subtle" />
      </div>
    )
  }

  const { headline, lines, flavor } = parsePost(stop.text, stop.links)
  const title = headline || stop.name
  // First-visit milestones the post itself doesn't carry (posted before the
  // bot announced them).
  const firsts = []
  if (stop.firstVisit?.country && !/First visit to /.test(stop.text || '')) firsts.push(stop.country)
  if (stop.firstVisit?.state && !(stop.text || '').includes(`First visit to ${stop.state.name}`)) firsts.push(stop.state.name)
  const allLines = [
    ...lines,
    ...firsts.map((name) => ({ icon: '🆕', key: `first-${name}`, segs: [{ text: `First visit to ${name}!` }] })),
  ]
  const coords = `${stop.lat.toFixed(5)}, ${stop.lon.toFixed(5)}`

  return (
    <div className="p-5 space-y-5">
      <header>
        <div className="flex items-center justify-between gap-3 text-xs">
          {isCurrent ? (
            <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-route">
              <span className="relative flex h-2 w-2">
                <span className="absolute inset-0 rounded-full bg-route animate-ping2" />
                <span className="relative h-2 w-2 rounded-full bg-route" />
              </span>
              Current stop · #{num(stop.n)}
            </span>
          ) : (
            <span className="font-semibold uppercase tracking-wider text-slate-500 dark:text-gh-muted">
              Stop #{num(stop.n)}
            </span>
          )}
          <time className="text-slate-500 dark:text-gh-muted" dateTime={new Date(stop.t * 1000).toISOString()} title={dateTimeLabel(stop.t)}>
            {timeAgo(stop.t, now)}
          </time>
        </div>
        <h2 className="mt-1.5 text-xl font-bold tracking-tight leading-snug text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        <div className="mt-1 flex items-center justify-between gap-3">
          <a
            href={`https://www.google.com/maps?q=${stop.lat},${stop.lon}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-xs text-slate-500 dark:text-gh-muted hover:text-route"
          >
            {coords} ↗
          </a>
          <ShareButton n={stop.n} title={title} />
        </div>
      </header>

      <ImageViewer images={stop.images} />

      <Videos videos={stop.videos} />

      {allLines.length > 0 && (
        <ul className="space-y-1.5">
          {allLines.map((l) => (
            <li key={l.key} className="flex gap-2.5 text-sm leading-snug text-slate-700 dark:text-slate-300">
              <span className="w-5 shrink-0 text-center" aria-hidden="true">
                {l.icon}
              </span>
              <span>
                {l.segs.map((seg, i) =>
                  seg.uri ? (
                    <a
                      key={i}
                      href={seg.uri}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-sky-700 dark:text-sky-400 underline decoration-sky-700/30 underline-offset-2 hover:decoration-current"
                    >
                      {seg.text}
                    </a>
                  ) : (
                    <span key={i}>{seg.text}</span>
                  )
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {flavor && <p className="text-lg tracking-widest" aria-hidden="true">{flavor}</p>}

      <div className="space-y-1.5">
      {(stop.countryCode || stop.country) && (
        <Link
          to={countryPath(stop.countryCode || stop.country)}
          className="block text-sm font-medium text-sky-700 dark:text-sky-400 hover:underline"
        >
          <span aria-hidden="true">{flag(stop.countryCode) || '🛂'}</span> Every stop in {stop.country} →
        </Link>
      )}
      {stop.state && (
        <Link
          to={statePath(stop.state.code)}
          className="block text-sm font-medium text-sky-700 dark:text-sky-400 hover:underline"
        >
          <span aria-hidden="true">{stateEmoji(stop.state.code)}</span> Every stop in {stop.state.name} →
        </Link>
      )}
      </div>

      <nav className="flex items-center gap-2">
        {stop.prev && (
          <Link
            to={`/stop/${stop.prev}`}
            className="flex-1 rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-subtle px-3 py-2 text-center text-sm font-medium hover:border-slate-400 dark:hover:border-slate-500 transition-colors"
          >
            ← Previous
          </Link>
        )}
        {stop.next ? (
          <Link
            to={stop.next === journey?.stops.at(-1)?.n ? '/' : `/stop/${stop.next}`}
            className="flex-1 rounded-lg border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-subtle px-3 py-2 text-center text-sm font-medium hover:border-slate-400 dark:hover:border-slate-500 transition-colors"
          >
            Next →
          </Link>
        ) : null}
        {stop.post && (
          <a
            href={stop.post}
            target="_blank"
            rel="noreferrer"
            className="flex-1 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-2 text-center text-sm font-medium text-white transition-colors"
          >
            🦋 Bluesky
          </a>
        )}
      </nav>

      {isCurrent && journey && <RecentJourney stops={journey.stops} currentN={stop.n} />}
      {isCurrent && journey && <OnThisDay stop={stop} journey={journey} />}
      {journey && <Lookalikes ns={stop.lookalikes} journey={journey} />}
      {journey && <BeenHereBefore stop={stop} stops={journey.stops} currentN={journey.stops.at(-1).n} />}
    </div>
  )
}
