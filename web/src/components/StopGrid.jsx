import { useEffect, useRef, useState } from 'react'
import { thumbUrl } from '../lib/data.js'
import { dateLabel, flag, num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'

const PAGE = 60

/**
 * Satellite thumbnails for `stops` (in display order), rendered a page at a
 * time as you scroll so thousands of stops stay fast.
 */
export default function StopGrid({ journey, stops }) {
  const [count, setCount] = useState(PAGE)
  const sentinel = useRef(null)
  const currentN = journey.stops.at(-1).n

  useEffect(() => setCount(PAGE), [stops])
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => e.isIntersecting && setCount((c) => Math.min(c + PAGE, stops.length)),
      { rootMargin: '800px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [stops, count])

  if (!stops.length) {
    return <p className="py-10 text-center text-sm text-slate-500 dark:text-gh-muted">No stops here yet.</p>
  }
  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {stops.slice(0, count).map((s) => (
          <li key={s.n}>
            <Link
              to={s.n === currentN ? '/' : `/stop/${s.n}`}
              className="group relative block overflow-hidden rounded-xl border border-slate-200 dark:border-gh-border bg-slate-200 dark:bg-gh-subtle"
            >
              <img
                src={thumbUrl(journey, s.n)}
                alt={`Satellite view of stop #${s.n}, ${s.name}`}
                loading="lazy"
                decoding="async"
                width="400"
                height="400"
                className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2 pb-1.5 pt-6 text-white">
                <span className="block truncate text-xs font-semibold">
                  {s.name} <span aria-hidden="true">{flag(s.cc)}</span>
                </span>
                <span className="block text-[10px] opacity-80">
                  #{num(s.n)} · {dateLabel(s.t)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {count < stops.length && <div ref={sentinel} className="h-10" aria-hidden="true" />}
    </>
  )
}
