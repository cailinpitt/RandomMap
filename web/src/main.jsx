import { lazy, StrictMode, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Header from './components/Header.jsx'
import { loadJourney } from './lib/data.js'
import { num } from './lib/format.js'
import { usePath } from './lib/router.jsx'
import { useLiveJourney } from './lib/schedule.js'
import './index.css'

// Pages load on demand, so e.g. the About page doesn't download the map
// library.
const AboutPage = lazy(() => import('./components/AboutPage.jsx'))
const DailyPage = lazy(() => import('./components/DailyPage.jsx'))
const CountryPage = lazy(() => import('./components/CountryPage.jsx'))
const DiaryPage = lazy(() => import('./components/DiaryPage.jsx'))
const GalleryPage = lazy(() => import('./components/GalleryPage.jsx'))
const MapLayout = lazy(() => import('./components/MapLayout.jsx'))
const PassportPage = lazy(() => import('./components/PassportPage.jsx'))
const StatePage = lazy(() => import('./components/StatePage.jsx'))
const StatsPage = lazy(() => import('./components/StatsPage.jsx'))

const TITLES = {
  '/passport': 'Passport · RandomMap',
  '/about': 'About · RandomMap',
  '/gallery': 'Gallery · RandomMap',
  '/stats': 'Stats · RandomMap',
  '/diary': 'Diary · RandomMap',
  '/daily': 'Guess where · RandomMap daily game',
}

const Loading = ({ what = 'the journey' }) => (
  <div className="p-8 text-center text-sm text-slate-500">Loading {what}…</div>
)

function App() {
  const path = usePath()
  const [journey, setJourney] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    loadJourney().then(setJourney).catch((e) => setError(e.message))
  }, [])

  useLiveJourney(journey, setJourney)

  const stopMatch = path.match(/^\/stop\/(\d+)\/?$/)
  const countryMatch = path.match(/^\/country\/([a-z0-9-]+)\/?$/)
  const stateMatch = path.match(/^\/state\/([a-z]{2})\/?$/)

  // Per-page titles (the prerendered HTML sets these too, for crawlers). The
  // country and state pages set their own once they know the name.
  useEffect(() => {
    if (countryMatch || stateMatch) return
    let title = TITLES[path] || 'RandomMap · a bot wandering the Earth'
    if (stopMatch && journey) {
      const s = journey.stops.find((x) => x.n === +stopMatch[1])
      if (s) title = `Stop #${num(s.n)}: ${s.name} · RandomMap`
    }
    document.title = title
  }, [path, journey, stopMatch?.[1], countryMatch?.[1], stateMatch?.[1]])

  let page
  if (error) page = <p className="p-8 text-center text-sm text-red-600">Couldn’t load the journey: {error}</p>
  else if (path === '/about') page = <AboutPage />
  else if (path === '/daily' || path === '/daily/') page = <DailyPage />
  else if (!journey) page = <Loading />
  else if (path === '/passport') page = <PassportPage />
  else if (path === '/gallery') page = <GalleryPage journey={journey} />
  else if (path === '/stats') page = <StatsPage journey={journey} />
  else if (path === '/diary') page = <DiaryPage journey={journey} />
  else if (countryMatch) page = <CountryPage journey={journey} slug={countryMatch[1]} />
  else if (stateMatch) page = <StatePage journey={journey} code={stateMatch[1]} />
  else if (path === '/' || stopMatch) page = <MapLayout journey={journey} n={stopMatch ? +stopMatch[1] : null} />
  else
    page = (
      <div className="p-8 text-center">
        <p className="text-4xl">🧭</p>
        <p className="mt-2 text-sm text-slate-600 dark:text-gh-muted">Somewhere remote… this page doesn’t exist.</p>
      </div>
    )

  return (
    <>
      <Header path={path} totals={journey?.totals} latest={journey?.stops.at(-1)} />
      <Suspense fallback={<Loading what="the page" />}>{page}</Suspense>
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
