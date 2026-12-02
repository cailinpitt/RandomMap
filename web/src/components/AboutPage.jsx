import { useEffect, useState } from 'react'
import { loadJourney } from '../lib/data.js'
import { num } from '../lib/format.js'
import { Link } from '../lib/router.jsx'

const A = 'text-sky-700 dark:text-sky-400 underline decoration-sky-700/30 underline-offset-2 hover:decoration-current'

function Ext({ href, children }) {
  return (
    <a className={A} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

function Section({ emoji, title, children }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gh-muted">
        <span aria-hidden="true">{emoji}</span> {title}
      </h2>
      <div className="space-y-2 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">{children}</div>
    </section>
  )
}

function Li({ emoji, children }) {
  return (
    <li className="flex gap-2.5">
      <span className="w-5 shrink-0 text-center" aria-hidden="true">
        {emoji}
      </span>
      <span>{children}</span>
    </li>
  )
}

export default function AboutPage() {
  const [totals, setTotals] = useState(null)
  useEffect(() => {
    loadJourney().then((j) => setTotals(j.totals))
  }, [])

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 space-y-8">
      <header className="space-y-3">
        <h1 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">🗺️</span> About RandomMap
        </h1>
        <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
          RandomMap is a bot that wanders the Earth. Every hour it moves to a new spot and posts what it sees from above
          to <Ext href="https://bsky.app/profile/randommap.fyi">@randommap.fyi</Ext> on Bluesky. This site follows the
          whole journey: where it is right now, every stop it has made, and a passport of the countries it has
          visited.
        </p>
        {totals && (
          <p className="text-sm text-slate-500 dark:text-gh-muted">
            So far: {num(totals.stops)} stops in {totals.countries} of {totals.ofCountries} countries and territories.
          </p>
        )}
      </header>

      <Section emoji="🧭" title="How it travels">
        <p>
          The bot doesn’t teleport at random. Most hours it walks on 50–280 miles from its last stop, roughly keeping
          its heading, so over days it follows coastlines, crosses deserts and drifts across continents. About one stop
          in eight, it catches a flight somewhere new, and very rarely it makes a special stop at a famous landmark or
          the exact opposite side of the planet.
        </p>
        <p>
          Spots are picked on real land, weighted by area, so every country and island can come up. Before posting,
          the bot scores the satellite image for detail and skips anything too plain: open ocean, cloud, ice, or a
          blank “no imagery” tile.
        </p>
      </Section>

      <Section emoji="📸" title="What each post shows">
        <ul className="space-y-1.5">
          <Li emoji="🛰️">A satellite view, the same view with roads and place names, and a map showing where on Earth it is.</Li>
          <Li emoji="🚶">A street-level photo, when one exists within a couple of miles.</Li>
          <Li emoji="📍">Where it is: “Somewhere 12 mi NW of Kovel, Ukraine”, named after the nearest real town.</Li>
          <Li emoji="🕓">The local time, sunrise or sunset, weather and elevation there.</Li>
          <Li emoji="📖">A link to the nearest Wikipedia article, or the nearest town’s.</Li>
          <Li emoji="🎬">Now and then, a video zooming in from orbit down to the spot.</Li>
          <Li emoji="🕰️">When a place has visibly changed over the years, a “then and now” fade between old and new imagery.</Li>
          <Li emoji="🆕">Milestones like a first visit to a country, and a weekly recap every Sunday.</Li>
        </ul>
      </Section>

      <Section emoji="🧳" title="On this site">
        <ul className="space-y-1.5">
          <Li emoji="📍">
            <Link to="/" className={A}>Journey</Link>: the current stop, the recent route, and a countdown to the next
            one. Tap any dot to open that stop, use <strong>Near me</strong> to find the closest stop to you (your
            location never leaves your device), <strong>Surprise me</strong> for a random one, or{' '}
            <strong>Replay</strong> to watch the journey play back. 🌗 shades where it’s night right now, and 🌐 turns
            the map into a globe.
          </Li>
          <Li emoji="🗂️">
            Every stop has its own page at <code>/stop/&lt;number&gt;</code>, with all of its images and videos and
            the other times the bot passed nearby. On a keyboard, ← and → step through the journey.
          </Li>
          <Li emoji="🖼️">
            <Link to="/gallery" className={A}>Gallery</Link>: every stop from above, filtered by continent or country;
            every zoom-in and <Link to="/gallery#then-and-now" className={A}>then-and-now</Link> video; and a{' '}
            <Link to="/gallery#colors" className={A}>color mosaic</Link> of the whole journey. Each stop also lists its
            lookalikes: stops elsewhere whose imagery has the same colors and texture.
          </Li>
          <Li emoji="🛂">
            <Link to="/passport" className={A}>Passport</Link>: every country visited, when it was first reached, and
            the ones still to go. Each country has a page with all of its stops.
          </Li>
          <Li emoji="📊">
            <Link to="/stats" className={A}>Stats</Link>: distance traveled, records like the hottest and northernmost
            stops, temperature and elevation along the way, and where the bot spends its time.
          </Li>
          <Li emoji="📔">
            <Link to="/diary" className={A}>Diary</Link>: the journey one week at a time, with the route, the countries
            it passed through and the week’s best views.
          </Li>
        </ul>
      </Section>

      <Section emoji="🧪" title="Open data">
        <p>
          Everything the site shows is published as JSON with no key needed, under{' '}
          <Ext href="https://data.randommap.fyi/data/journey.json">data.randommap.fyi</Ext>: the full journey, one file per
          stop, the passport, stats and videos. It updates a few minutes after each post. See{' '}
          <Ext href="/llms.txt">llms.txt</Ext> for a guide and <Ext href="/llms-full.txt">llms-full.txt</Ext> for the
          formats. If you build something with it, a credit is appreciated.
        </p>
      </Section>

      <Section emoji="🙏" title="Credits">
        <p>
          Aerial imagery from Google Maps; historical imagery from Esri World Imagery Wayback (Esri, Vantor, Earthstar
          Geographics). Map tiles by <Ext href="https://openfreemap.org">OpenFreeMap</Ext> with data ©{' '}
          <Ext href="https://www.openstreetmap.org/copyright">OpenStreetMap</Ext> contributors. Country shapes from{' '}
          <Ext href="https://www.naturalearthdata.com">Natural Earth</Ext>; town names from{' '}
          <Ext href="https://www.geonames.org">GeoNames</Ext> (CC BY 4.0); weather from{' '}
          <Ext href="https://open-meteo.com">Open-Meteo</Ext>; articles from Wikipedia.
        </p>
        <p>
          The bot and this site are open source on{' '}
          <Ext href="https://github.com/cailinpitt/RandomMap">GitHub</Ext>. Inspired by the Earth View extension for
          Chrome, and started during a five-hour layover.
        </p>
      </Section>
    </main>
  )
}
