import { num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'
import { setDark, useDark } from '../lib/theme.js'

function NavLink({ to, active, label, children }) {
  return (
    <Link
      to={to}
      aria-label={label}
      title={label}
      className={`rounded-lg px-2 sm:px-2.5 py-1.5 text-sm font-medium transition-colors ${
        active
          ? 'bg-slate-100 text-slate-900 dark:bg-gh-subtle dark:text-slate-100'
          : 'text-slate-600 hover:text-slate-900 dark:text-gh-muted dark:hover:text-slate-100'
      }`}
    >
      {children}
    </Link>
  )
}

export default function Header({ path, totals }) {
  const dark = useDark()
  return (
    <header className="relative z-20 h-14 border-b border-slate-200 dark:border-gh-border bg-white dark:bg-gh-surface">
      <div className="flex h-full items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-1.5 sm:gap-2 text-base sm:text-lg font-bold tracking-tight hover:opacity-80 transition-opacity"
            aria-label="RandomMap home"
          >
            <span aria-hidden="true">🗺️</span>
            {/* Too narrow for the name next to five buttons below ~350px. */}
            <span className="max-[349px]:hidden">RandomMap</span>
          </Link>
          {totals && (
            <span className="hidden md:inline text-xs text-slate-500 dark:text-gh-muted">
              {num(totals.stops)} stops · {totals.countries} of {totals.ofCountries} countries
            </span>
          )}
        </div>
        <nav className="flex shrink-0 items-center sm:gap-1">
          <NavLink to="/" label="Journey" active={path === '/' || path.startsWith('/stop/')}>
            <span aria-hidden="true">📍</span> <span className="hidden sm:inline">Journey</span>
          </NavLink>
          <NavLink to="/passport" label="Passport" active={path === '/passport'}>
            <span aria-hidden="true">🛂</span> <span className="hidden sm:inline">Passport</span>
          </NavLink>
          <NavLink to="/about" label="About" active={path === '/about'}>
            <span aria-hidden="true">ℹ️</span> <span className="hidden sm:inline">About</span>
          </NavLink>
          <a
            href="https://bsky.app/profile/randommap.fyi"
            target="_blank"
            rel="noreferrer"
            aria-label="Follow on Bluesky"
            title="Follow on Bluesky"
            className="rounded-lg px-2 sm:px-2.5 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-gh-muted dark:hover:text-slate-100 transition-colors"
          >
            <span aria-hidden="true">🦋</span> <span className="hidden sm:inline">Follow</span>
          </a>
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
