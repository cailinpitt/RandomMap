import { useEffect, useState } from 'react'
import { refreshJourney } from './data.js'

// The bot posts at :45 past every hour (cron), and the site's data is
// published at :52, so a new stop shows up here around :53. Minutes past the
// hour are the same in UTC as on the server for whole-hour time zones.
const POST_MINUTE = 45
const PUBLISH_DELAY_MS = 8 * 60 * 1000
const HOUR = 60 * 60 * 1000

/** The next post time (ms) after `now`. */
export const nextPostAt = (now = Date.now()) => {
  const d = new Date(now)
  d.setUTCMinutes(POST_MINUTE, 0, 0)
  if (d.getTime() <= now) d.setTime(d.getTime() + HOUR)
  return d.getTime()
}

/** The post time a stop posted at `t` (unix seconds) belongs to. */
export const postSlot = (t) => nextPostAt(t * 1000 - 10 * 60 * 1000)

/** Re-renders every `ms` and returns the current time. */
export const useNow = (ms = 1000) => {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

/**
 * Keep the journey current: once the next stop should have been published,
 * check for it every minute (every 5 once it's well overdue, e.g. a skipped
 * hour), only while the page is visible.
 */
export const useLiveJourney = (journey, setJourney) => {
  const latestT = journey?.stops.at(-1)?.t
  useEffect(() => {
    if (!latestT) return
    const due = postSlot(latestT) + HOUR + PUBLISH_DELAY_MS
    let timer
    const check = async () => {
      clearTimeout(timer)
      const now = Date.now()
      if (now >= due && document.visibilityState === 'visible') {
        try {
          const j = await refreshJourney()
          if (j.stops.at(-1).t !== latestT) return setJourney(j)
        } catch {
          // Offline or a blip; try again next round.
        }
      }
      const wait = now < due ? Math.min(due - now, 10 * 60 * 1000) : now - due > 20 * 60 * 1000 ? 5 * 60 * 1000 : 60 * 1000
      timer = setTimeout(check, wait)
    }
    check()
    const onVisible = () => document.visibilityState === 'visible' && Date.now() >= due && check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [latestT, setJourney])
}

/**
 * What to show for the next stop: { arriving: true } between the post time and
 * the stop appearing here, otherwise { ms } until the next post. If a post is
 * well overdue (a skipped hour), count down to the following one instead.
 */
export const nextStopStatus = (latestT, now) => {
  const expected = postSlot(latestT) + HOUR
  if (now >= expected && now < expected + 30 * 60 * 1000) return { arriving: true }
  return { ms: (now < expected ? expected : nextPostAt(now)) - now }
}
