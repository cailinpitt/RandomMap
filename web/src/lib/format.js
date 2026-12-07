export const num = (n) => Math.round(n).toLocaleString('en-US')

export const flag = (cc) =>
  cc && /^[A-Z]{2}$/.test(cc)
    ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : ''

export const timeAgo = (unixSeconds, now = Date.now()) => {
  const s = Math.max(0, Math.round(now / 1000 - unixSeconds))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hr${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`
  return dateLabel(unixSeconds)
}

export const dateLabel = (unixSeconds) =>
  new Date(unixSeconds * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export const dateTimeLabel = (unixSeconds) =>
  new Date(unixSeconds * 1000).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  })

export const LEG_EMOJI = { start: '🚩', walk: '🧭', flight: '✈️', landmark: '✨', antipode: '🔄', ferry: '⛴️' }

// Same dot colors as the bot's bio ("Recent Journey").
export const RECENT_DOTS = ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚫']

/** Great-circle distance in miles. */
export const milesBetween = (a, b) => {
  const toRad = Math.PI / 180
  const dLat = (b.lat - a.lat) * toRad
  const dLon = (b.lon - a.lon) * toRad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export const distanceLabel = (mi) => (mi < 10 ? `${mi.toFixed(1)} mi` : `${num(mi)} mi`)
