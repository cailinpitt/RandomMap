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

export default function AboutPage() {
  const [totals, setTotals] = useState(null)
  useEffect(() => {
    loadJourney().then((j) => setTotals(j.totals))
  }, [])

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 space-y-8">
      <header className="space-y-3">
        <h1 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">🗺️</span> About
        </h1>
        <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
          RandomMap is a little bot that wanders around the planet. Once an hour it picks a new spot, grabs the view from
          above, and posts it to <Ext href="https://bsky.app/profile/randommap.fyi">@randommap.fyi</Ext> on Bluesky.
          This site keeps track of everywhere it’s been.
        </p>
        {totals && (
          <p className="text-[15px] text-slate-700 dark:text-slate-300">
            So far it’s made {num(totals.stops)} stops in {totals.countries} countries.
          </p>
        )}
      </header>

      <Section emoji="🧭" title="How it gets around">
        <p>
          It started out teleporting somewhere random every hour, which was fun but never felt like it was going
          anywhere. Now it actually travels. Most hours it heads another 50 to 280 miles in roughly the same direction,
          so you can watch it follow a coastline or slowly make its way across a desert. If there’s nothing but sea
          ahead, it takes a ferry. Every so often it catches a flight somewhere new, sometimes to the start of a trip
          like following the Nile or driving Route 66, which it then follows for a day or two. Once in a while it
          detours to a famous landmark or jumps to the exact opposite side of the world.
        </p>
        <p>
          It only lands on land, and if the picture is boring (all ocean, clouds, or a blank tile) it tries somewhere
          else.
        </p>
      </Section>

      <Section emoji="📸" title="What’s in a post">
        <p>
          Each post is the satellite view. A reply adds the same view with labels and a map showing where in the world it
          is, plus a street photo if there’s one nearby. The post names the closest town (“Somewhere 12 mi NW of Kovel, Ukraine”),
          gives the local time and weather, and links a nearby Wikipedia article.
        </p>
        <p>
          Sometimes there’s a video zooming in from space, or a then-and-now fade if the place has changed a lot over
          the years. On Sundays it posts a recap of the week.
        </p>
      </Section>

      <Section emoji="🧳" title="Poking around">
        <p>
          Click any dot on the <Link to="/" className={A}>map</Link> to see that stop, or hit Near me to find the one
          closest to you (your location never leaves your device). The <Link to="/gallery" className={A}>gallery</Link>,{' '}
          <Link to="/passport" className={A}>passport</Link>, <Link to="/stats" className={A}>stats</Link> and{' '}
          <Link to="/diary" className={A}>diary</Link> are all up top. If you find a stop you like, scroll down to its
          lookalikes: spots on the other side of the world that look almost the same from above.
        </p>
      </Section>

      <Section emoji="🧪" title="The data">
        <p>
          All of it is public JSON at{' '}
          <Ext href="https://data.randommap.fyi/data/journey.json">data.randommap.fyi</Ext>, no key needed, and it
          updates a few minutes after each post. The format is written up in <Ext href="/llms-full.txt">llms-full.txt</Ext>.
          If you make something with it, I’d love to see it.
        </p>
      </Section>

      <Section emoji="🙏" title="Thanks">
        <p>
          The idea came from Google’s Earth View extension for Chrome, and the first version was written during a
          five-hour layover. The code is on <Ext href="https://github.com/cailinpitt/RandomMap">GitHub</Ext>.
        </p>
        <p className="text-sm text-slate-500 dark:text-gh-muted">
          Imagery from Google Maps and Esri World Imagery Wayback (Esri, Vantor, Earthstar Geographics). Map tiles from{' '}
          <Ext href="https://openfreemap.org">OpenFreeMap</Ext>, map data ©{' '}
          <Ext href="https://www.openstreetmap.org/copyright">OpenStreetMap</Ext> contributors. Country shapes from{' '}
          <Ext href="https://www.naturalearthdata.com">Natural Earth</Ext>, town names from{' '}
          <Ext href="https://www.geonames.org">GeoNames</Ext> (CC BY 4.0), weather from{' '}
          <Ext href="https://open-meteo.com">Open-Meteo</Ext>, and articles from Wikipedia.
        </p>
      </Section>
    </main>
  )
}
