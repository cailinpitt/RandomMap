import { useEffect, useRef, useState } from 'react'
import { num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { setDark, useDark } from '../lib/theme.js'
import NextStop from './NextStop.jsx'

const ITEM = 'rounded-lg px-2 lg:px-2.5 py-1.5 text-sm font-medium transition-colors'
const IDLE = 'text-slate-600 hover:text-slate-900 dark:text-gh-muted dark:hover:text-slate-100'
const ACTIVE = 'bg-slate-100 text-slate-900 dark:bg-gh-subtle dark:text-slate-100'

const PAGES = [
  { to: '/', emoji: '📍', label: 'Journey', match: (p) => p === '/' || p.startsWith('/stop/'), primary: true },
  { to: '/gallery', emoji: '🖼️', label: 'Gallery', match: (p) => p === '/gallery', primary: true },
  { to: '/daily', emoji: '🧭', label: 'Daily', match: (p) => p.startsWith('/daily'), primary: true },
  { to: '/passport', emoji: '🛂', label: 'Passport', match: (p) => p === '/passport' || p.startsWith('/country/') || p.startsWith('/state/'), primary: true },
  { to: '/stats', emoji: '📊', label: 'Stats', match: (p) => p === '/stats' },
  { to: '/diary', emoji: '📔', label: 'Diary', match: (p) => p === '/diary' },
  { to: '/about', emoji: 'ℹ️', label: 'About', match: (p) => p === '/about' },
]
const BLUESKY = 'https://bsky.app/profile/randommap.fyi'

function NavLink({ page, path, iconOnly }) {
  return (
    <Link
      to={page.to}
      aria-label={page.label}
      title={page.label}
      className={`${ITEM} ${page.match(path) ? ACTIVE : IDLE}`}
    >
      <span aria-hidden="true">{page.emoji}</span>
      {!iconOnly && <span className="ml-1">{page.label}</span>}
    </Link>
  )
}

/** Phones and tablets: the secondary pages in a small dropdown. */
function MoreMenu({ path }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => setOpen(false), [path])
  useEffect(() => {
    if (!open) return
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    addEventListener('pointerdown', close)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', close)
      removeEventListener('keydown', esc)
    }
  }, [open])
  const active = PAGES.some((p) => !p.primary && p.match(path))
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="More pages"
        title="More"
        className={`${ITEM} ${active || open ? ACTIVE : IDLE}`}
      >
        <span aria-hidden="true">☰</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1.5 w-48 rounded-xl border border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface p-1 shadow-lg"
        >
          {PAGES.filter((p) => !p.primary).map((p) => (
            <Link
              key={p.to}
              to={p.to}
              role="menuitem"
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${p.match(path) ? ACTIVE : `${IDLE} hover:bg-slate-50 dark:hover:bg-gh-subtle`}`}
            >
              <span aria-hidden="true">{p.emoji}</span> {p.label}
            </Link>
          ))}
          <a
            href={BLUESKY}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${IDLE} hover:bg-slate-50 dark:hover:bg-gh-subtle`}
          >
            <span aria-hidden="true">🦋</span> Follow on Bluesky
          </a>
        </div>
      )}
    </div>
  )
}

export default function Header({ path, totals, latest }) {
  const dark = useDark()
  return (
    <header className="relative z-30 h-14 border-b border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface">
      <div className="flex h-full items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-1.5 sm:gap-2 text-base sm:text-lg font-bold tracking-tight hover:opacity-80 transition-opacity"
            aria-label="RandomMap home"
          >
            <span aria-hidden="true">🗺️</span>
            {/* Too narrow for the name next to the countdown and buttons on small phones. */}
            <span className="max-[419px]:hidden">RandomMap</span>
          </Link>
          {latest && <NextStop latest={latest} />}
          {totals && (
            <span className="hidden xl:inline text-xs text-slate-500 dark:text-gh-muted">
              {num(totals.stops)} stops · {totals.countries} of {totals.ofCountries} countries
            </span>
          )}
        </div>
        <nav className="flex shrink-0 items-center lg:gap-1">
          {/* Phones and tablets: icons, with the rest under ☰. */}
          <div className="flex items-center lg:hidden">
            {PAGES.filter((p) => p.primary).map((p) => (
              <NavLink key={p.to} page={p} path={path} iconOnly />
            ))}
            <MoreMenu path={path} />
          </div>
          {/* Desktop: everything, labelled. */}
          <div className="hidden items-center gap-1 lg:flex">
            {PAGES.map((p) => (
              <NavLink key={p.to} page={p} path={path} />
            ))}
            <a href={BLUESKY} target="_blank" rel="noreferrer" className={`${ITEM} ${IDLE}`}>
              <span aria-hidden="true">🦋</span> Follow
            </a>
          </div>
          <button
            type="button"
            onClick={() => setDark(!dark)}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="ml-1 shrink-0 rounded-lg border border-slate-200 dark:border-gh-border px-2 py-1 text-sm hover:bg-slate-100 dark:hover:bg-gh-subtle transition-colors"
          >
            {dark ? '☀️' : '🌙'}
          </button>
        </nav>
      </div>
    </header>
  )
}
