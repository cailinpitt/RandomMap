// Rules of the daily "Guess where" game, kept free of I/O so they can be
// tested with plain Node (worker/test).

/** Guesses allowed per puzzle. */
export const MAX_GUESSES = 5
/** A guess this close (miles) solves the puzzle. */
export const SOLVE_MI = 200
/** Puzzles are drawn from stops at least this old, so they're not on the home page. */
export const MIN_AGE_DAYS = 14
/** A new puzzle stays at least this far (miles) from the last few puzzles. */
export const SPREAD_MI = 300
/** ...counting this many recent puzzles. */
export const SPREAD_DAYS = 14

const EARTH_MI = 3958.8
const toRad = Math.PI / 180

/** Great-circle distance in miles. */
export const milesBetween = (a, b) => {
  const dLat = (b.lat - a.lat) * toRad
  const dLon = (b.lon - a.lon) * toRad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_MI * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Initial great-circle bearing from a to b, degrees clockwise from north. */
export const bearingDeg = (a, b) => {
  const φ1 = a.lat * toRad
  const φ2 = b.lat * toRad
  const Δλ = (b.lon - a.lon) * toRad
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return (Math.atan2(y, x) / toRad + 360) % 360
}

const ARROWS = ['⬆️', '↗️', '➡️', '↘️', '⬇️', '↙️', '⬅️', '↖️']
export const arrowFor = (deg) => ARROWS[Math.round(deg / 45) % 8]

/** 'YYYY-MM-DD' for the UTC day containing `date`. */
export const dayKey = (date = new Date()) => date.toISOString().slice(0, 10)

/** Puzzle number: launch day is #1. */
export const puzzleNumber = (day, launchDay) =>
  Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${launchDay}T00:00:00Z`)) / 86400000) + 1

export const isDayKey = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))

/**
 * Pick the stop for a new puzzle from journey.json's compact stops
 * ([n, lat, lon, name, cc, leg, t]). Skips stops already used, recent stops,
 * stops without a country (the bot's earliest, oddly placed ones) and stops
 * near recent puzzles. `rand` is injectable for tests.
 */
export const candidateStops = (stops, { used, recent, nowSec }) => {
  const cutoff = nowSec - MIN_AGE_DAYS * 86400
  return stops
    .map(([n, lat, lon, , cc, , t]) => ({ n, lat, lon, cc, t }))
    .filter((s) => s.cc && s.t < cutoff && !used.has(s.n))
    .filter((s) => recent.every((p) => milesBetween(s, p) >= SPREAD_MI))
}

/** Shuffle a copy (Fisher–Yates). */
export const shuffled = (list, rand = Math.random) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Score one guess against the answer. */
export const scoreGuess = (answer, guess) => {
  const mi = milesBetween(guess, answer)
  const bearing = bearingDeg(guess, answer)
  return {
    lat: +guess.lat.toFixed(4),
    lon: +guess.lon.toFixed(4),
    mi: Math.round(mi * 10) / 10,
    bearing: Math.round(bearing),
    arrow: mi <= SOLVE_MI ? '🎯' : arrowFor(bearing),
  }
}

/** Share-grid square for a distance. */
export const squareFor = (mi) => (mi <= SOLVE_MI ? '🟩' : mi <= 750 ? '🟨' : mi <= 2000 ? '🟧' : '🟥')

const hourLabel = (h) => {
  const hr = Math.round(h) % 24
  if (hr === 0) return 'midnight'
  if (hr === 12) return 'noon'
  return `${hr % 12} ${hr < 12 ? 'AM' : 'PM'}`
}

/**
 * Hints unlocked after `guessCount` wrong guesses: one more per guess.
 * The hybrid (labeled) view is served by the image endpoint once unlocked.
 */
export const hintsFor = (puzzle, guessCount) => {
  const all = []
  all.push({ kind: 'continent', label: 'Continent', text: puzzle.continent || 'Unknown' })

  // Local solar time of the bot's visit: a rough longitude hint.
  const solarH = ((((puzzle.t / 3600 + puzzle.lon / 15) % 24) + 24) % 24)
  const bits = [`The bot stopped here around ${hourLabel(solarH)} local time`]
  if (puzzle.temp_f != null) bits.push(`it was ${Math.round(puzzle.temp_f)}°F`)
  if (puzzle.elevation_ft != null) bits.push(`the ground is ${Math.round(puzzle.elevation_ft).toLocaleString('en-US')} ft above sea level`)
  const climate = bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(', ')} and ${bits.at(-1)}`
  all.push({ kind: 'climate', label: 'On the day', text: `${climate}.` })

  all.push({ kind: 'hybrid', label: 'Labeled view', text: 'The same spot with roads and names.' })
  all.push({ kind: 'country', label: 'Country', text: puzzle.country || 'Unknown', cc: puzzle.cc })
  return all.slice(0, Math.min(guessCount, MAX_GUESSES - 1))
}

/** Whether the hybrid view has been unlocked after `guessCount` guesses. */
export const hybridUnlocked = (guessCount, finished) =>
  finished || hintsFor({ t: 0, lon: 0 }, guessCount).some((h) => h.kind === 'hybrid')

/**
 * Apply a guess to a game. Returns the new game fields, or throws a message
 * for an invalid move.
 */
export const applyGuess = (puzzle, game, guess) => {
  if (game.finished) throw new Error('This puzzle is already finished.')
  if (game.guesses.length >= MAX_GUESSES) throw new Error('No guesses left.')
  const scored = scoreGuess(puzzle, guess)
  const guesses = [...game.guesses, scored]
  const solved = scored.mi <= SOLVE_MI
  const finished = solved || guesses.length >= MAX_GUESSES
  const bestMi = Math.min(...guesses.map((g) => g.mi))
  return { guesses, solved, finished, bestMi }
}

export const validGuess = (g) =>
  g && Number.isFinite(g.lat) && Number.isFinite(g.lon) && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 540

/** Wrap a longitude into [-180, 180). */
export const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180

/** Nicknames: 2–20 letters, digits, spaces, _ . - ; null clears it. */
export const cleanNickname = (raw) => {
  if (raw == null || raw === '') return null
  const s = String(raw).normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (s.length < 2 || s.length > 20) throw new Error('Nicknames are 2–20 characters.')
  if (!/^[\p{L}\p{N} _.\-]+$/u.test(s)) throw new Error('Use letters, numbers, spaces, _ . or -.')
  return s
}

export const isPlayerId = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)

/**
 * Lifetime stats from a player's finished games, oldest first:
 * [{ day, solved, n_guesses }].
 */
export const playerStats = (games, today) => {
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let wins = 0
  for (const g of games) if (g.solved) (wins++, dist[g.n_guesses]++)

  const prevDay = (d) => dayKey(new Date(Date.parse(`${d}T00:00:00Z`) - 86400000))
  const solvedDays = new Set(games.filter((g) => g.solved).map((g) => g.day))
  let maxStreak = 0
  let run = 0
  let last = null
  for (const g of games) {
    run = g.solved ? (last && prevDay(g.day) === last ? run + 1 : 1) : 0
    last = g.solved ? g.day : null
    maxStreak = Math.max(maxStreak, run)
  }
  // The current streak survives until today's puzzle is lost or a day is missed.
  let current = 0
  let d = solvedDays.has(today) ? today : prevDay(today)
  while (solvedDays.has(d)) (current++, (d = prevDay(d)))
  return { played: games.length, wins, currentStreak: current, maxStreak, distribution: dist }
}
