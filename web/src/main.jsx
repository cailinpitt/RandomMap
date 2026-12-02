import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AboutPage from './components/AboutPage.jsx'
import Header from './components/Header.jsx'
import MapLayout from './components/MapLayout.jsx'
import PassportPage from './components/PassportPage.jsx'
import { loadJourney } from './lib/data.js'
import { num } from './lib/format.js'
import { usePath } from './lib/router.jsx'
import { useLiveJourney } from './lib/schedule.js'
import './index.css'

function App() {
  const path = usePath()
  const [journey, setJourney] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    loadJourney().then(setJourney).catch((e) => setError(e.message))
  }, [])

  useLiveJourney(journey, setJourney)

  const stopMatch = path.match(/^\/stop\/(\d+)\/?$/)

  // Per-page titles (the prerendered HTML sets these too, for crawlers).
  useEffect(() => {
    let title = 'RandomMap · a bot wandering the Earth'
    if (path === '/passport') title = 'Passport · RandomMap'
    else if (path === '/about') title = 'About · RandomMap'
    else if (stopMatch && journey) {
      const s = journey.stops.find((x) => x.n === +stopMatch[1])
      if (s) title = `Stop #${num(s.n)}: ${s.name} · RandomMap`
    }
    document.title = title
  }, [path, journey, stopMatch?.[1]])
  let page
  if (error) page = <p className="p-8 text-center text-sm text-red-600">Couldn’t load the journey: {error}</p>
  else if (!journey) page = <div className="p-8 text-center text-sm text-slate-500">Loading the journey…</div>
  else if (path === '/passport') page = <PassportPage />
  else if (path === '/about') page = <AboutPage />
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
      <Header path={path} totals={journey?.totals} />
      {page}
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
