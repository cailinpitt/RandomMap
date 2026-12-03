// randommap.fyi daily "Guess where" game API (Cloudflare Worker + D1).
//
// Every visitor gets the same past stop's satellite image each UTC day and has
// up to five map guesses. The Worker owns each game, so the answer only leaves
// it once a player has finished (or the day is over).
//
//   GET  /v1/daily                   today's puzzle and your game
//   GET  /v1/daily/:day              a puzzle and your game (past days include the answer)
//   POST /v1/daily/:day/guess        { lat, lon } → your game
//   GET  /v1/daily/:day/image/:kind  satellite, or hybrid once unlocked (?p=<player>)
//   GET  /v1/daily/:day/stats        players, results and the leaderboard
//   GET  /v1/me                      your nickname and lifetime stats
//   POST /v1/me                      { nickname }
//
// Players are anonymous: the site keeps a random UUID in localStorage and
// sends it as X-Player.

import {
  MAX_GUESSES, SOLVE_MI, SPREAD_DAYS, applyGuess, candidateStops, cleanNickname, dayKey, hintsFor,
  hybridUnlocked, isDayKey, isPlayerId, playerStats, puzzleNumber, shuffled, validGuess, wrapLon,
} from './game.js'

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const corsHeaders = (req, env) => {
  const origin = req.headers.get('Origin')
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim())
  if (!origin || !allowed.includes(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Player',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

const now = () => Math.floor(Date.now() / 1000)

const playerFrom = (req, url) => {
  const id = req.headers.get('X-Player') || url.searchParams.get('p')
  return isPlayerId(id) ? id : null
}

const requirePlayer = (req, url) => {
  const id = playerFrom(req, url)
  if (!id) throw new HttpError(400, 'Missing or invalid X-Player.')
  return id
}

// --- Puzzles -------------------------------------------------------------------

const getJSON = async (env, path) => {
  const res = await fetch(`${env.DATA_BASE}/${path}`, { cf: { cacheTtl: 300 } })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.json()
}

const mediaExists = async (env, n, kind) => {
  const res = await fetch(`${env.DATA_BASE}/media/${n}/${kind}.webp`, { method: 'HEAD', cf: { cacheTtl: 3600 } })
  return res.ok
}

/** Today's puzzle row, choosing a stop for it if nobody has asked yet. */
const ensurePuzzle = async (env, day) => {
  const existing = await env.DB.prepare('SELECT * FROM puzzles WHERE day = ?').bind(day).first()
  if (existing) return existing

  const [journey, usedRows] = await Promise.all([
    getJSON(env, 'data/journey.json'),
    env.DB.prepare('SELECT day, stop_n, lat, lon FROM puzzles').all(),
  ])
  const used = new Set(usedRows.results.map((r) => r.stop_n))
  const recent = usedRows.results.filter((r) => r.day >= dayKey(new Date(Date.now() - SPREAD_DAYS * 86400000)))
  const pool = shuffled(candidateStops(journey.stops, { used, recent, nowSec: now() }))

  // Take the first candidate whose archived images are all there.
  for (const c of pool.slice(0, 12)) {
    const [sat, hyb] = await Promise.all([mediaExists(env, c.n, 'satellite'), mediaExists(env, c.n, 'hybrid')])
    if (!sat || !hyb) continue
    const stop = await getJSON(env, `data/stops/${c.n}.json`)
    // Two first requests can race; whichever insert lands is the puzzle.
    await env.DB.prepare(
      `INSERT OR IGNORE INTO puzzles
         (day, stop_n, lat, lon, name, country, cc, continent, elevation_ft, temp_f, t, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(day, stop.n, stop.lat, stop.lon, stop.name, stop.country, stop.countryCode, stop.continent,
        stop.elevationFt, stop.tempF, stop.t, now())
      .run()
    return env.DB.prepare('SELECT * FROM puzzles WHERE day = ?').bind(day).first()
  }
  throw new Error('No eligible stop found for a puzzle.')
}

/** A day's puzzle: today's is created on demand; other days must exist. */
const puzzleFor = async (env, day) => {
  const today = dayKey()
  if (!isDayKey(day) || day > today) throw new HttpError(404, 'No puzzle for that day.')
  if (day === today) return ensurePuzzle(env, day)
  const p = await env.DB.prepare('SELECT * FROM puzzles WHERE day = ?').bind(day).first()
  if (!p) throw new HttpError(404, 'No puzzle for that day.')
  return p
}

const loadGame = async (env, day, playerId) => {
  if (!playerId) return null
  const row = await env.DB.prepare('SELECT * FROM games WHERE day = ? AND player_id = ?').bind(day, playerId).first()
  return row && { ...row, guesses: JSON.parse(row.guesses), solved: !!row.solved, finished: !!row.finished }
}

const gameState = (env, puzzle, game, playerId) => {
  const today = dayKey()
  const guesses = game?.guesses || []
  const finished = !!game?.finished
  const over = finished || puzzle.day < today
  // Relative: the site resolves them against the API's origin.
  const base = `/v1/daily/${puzzle.day}/image`
  const nextDay = new Date(Date.parse(`${puzzle.day}T00:00:00Z`) + 86400000)
  return {
    day: puzzle.day,
    number: puzzleNumber(puzzle.day, env.LAUNCH_DAY),
    live: puzzle.day === today,
    endsAt: nextDay.toISOString(),
    maxGuesses: MAX_GUESSES,
    solveMi: SOLVE_MI,
    images: {
      satellite: `${base}/satellite`,
      hybrid: over || hybridUnlocked(guesses.length, finished)
        ? `${base}/hybrid${playerId && puzzle.day === today ? `?p=${playerId}` : ''}`
        : null,
    },
    guesses,
    hints: hintsFor(puzzle, over ? MAX_GUESSES : guesses.length),
    finished,
    solved: !!game?.solved,
    bestMi: game?.best_mi ?? null,
    answer: over
      ? { n: puzzle.stop_n, lat: puzzle.lat, lon: puzzle.lon, name: puzzle.name, country: puzzle.country, cc: puzzle.cc }
      : null,
  }
}

// --- Handlers ------------------------------------------------------------------

const getPuzzle = async (env, req, url, day) => {
  const puzzle = await puzzleFor(env, day)
  const playerId = playerFrom(req, url)
  const game = await loadGame(env, puzzle.day, playerId)
  return json(gameState(env, puzzle, game, playerId))
}

const postGuess = async (env, req, url, day) => {
  const playerId = requirePlayer(req, url)
  if (day !== dayKey()) throw new HttpError(409, 'That puzzle has ended. Try today’s!')
  const body = await req.json().catch(() => null)
  if (!validGuess(body)) throw new HttpError(400, 'Send { lat, lon }.')
  const guess = { lat: body.lat, lon: wrapLon(body.lon) }

  const puzzle = await puzzleFor(env, day)
  const game = (await loadGame(env, day, playerId)) || { guesses: [], finished: false, isNew: true }
  let next
  try {
    next = applyGuess(puzzle, game, guess)
  } catch (e) {
    throw new HttpError(409, e.message)
  }

  const t = now()
  await env.DB.prepare('INSERT OR IGNORE INTO players (id, created_at) VALUES (?, ?)').bind(playerId, t).run()
  const fields = [JSON.stringify(next.guesses), next.guesses.length, next.bestMi, +next.solved, +next.finished, next.finished ? t : null]
  // Guard on the guess count so a double-submitted guess can't count twice.
  const result = game.isNew
    ? await env.DB.prepare(
        `INSERT OR IGNORE INTO games (guesses, n_guesses, best_mi, solved, finished, finished_at, day, player_id, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(...fields, day, playerId, t).run()
    : await env.DB.prepare(
        `UPDATE games SET guesses = ?, n_guesses = ?, best_mi = ?, solved = ?, finished = ?, finished_at = ?
         WHERE day = ? AND player_id = ? AND n_guesses = ?`
      ).bind(...fields, day, playerId, game.guesses.length).run()
  if (!result.meta.changes) throw new HttpError(409, 'That guess was already counted. Reload to catch up.')

  const saved = { ...next, best_mi: next.bestMi }
  return json(gameState(env, puzzle, saved, playerId))
}

const getImage = async (env, req, url, day, kind) => {
  if (kind !== 'satellite' && kind !== 'hybrid') throw new HttpError(404, 'Not found.')
  const puzzle = await puzzleFor(env, day)
  const over = day < dayKey()
  if (kind === 'hybrid' && !over) {
    const game = await loadGame(env, day, playerFrom(req, url))
    if (!game || !hybridUnlocked(game.guesses.length, game.finished)) throw new HttpError(403, 'Not unlocked yet.')
  }
  const res = await fetch(`${env.DATA_BASE}/media/${puzzle.stop_n}/${kind}.webp`, { cf: { cacheTtl: 86400 } })
  if (!res.ok) throw new HttpError(502, 'Image unavailable.')
  // Only the bytes and type: no ETag or other headers that could tie the
  // image back to its stop.
  return new Response(res.body, {
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': kind === 'satellite' || over ? 'public, max-age=86400' : 'private, max-age=86400',
    },
  })
}

const getStats = async (env, req, url, day) => {
  const puzzle = await puzzleFor(env, day)
  const playerId = playerFrom(req, url)
  const db = env.DB
  const [totals, byGuesses, byDistance, board, mine] = await Promise.all([
    db.prepare(
      `SELECT COUNT(*) AS players, COALESCE(SUM(finished), 0) AS finished, COALESCE(SUM(solved), 0) AS solved
       FROM games WHERE day = ?`
    ).bind(day).first(),
    db.prepare('SELECT n_guesses AS n, COUNT(*) AS count FROM games WHERE day = ? AND solved = 1 GROUP BY n_guesses')
      .bind(day).all(),
    db.prepare(
      `SELECT CASE WHEN best_mi <= 200 THEN 'close' WHEN best_mi <= 750 THEN 'near'
                   WHEN best_mi <= 2000 THEN 'far' ELSE 'veryFar' END AS band, COUNT(*) AS count
       FROM games WHERE day = ? AND finished = 1 GROUP BY band`
    ).bind(day).all(),
    db.prepare(
      `SELECT g.player_id, p.nickname, g.n_guesses, g.solved, g.best_mi
       FROM games g LEFT JOIN players p ON p.id = g.player_id
       WHERE g.day = ? AND g.finished = 1
       ORDER BY g.solved DESC, CASE WHEN g.solved = 1 THEN g.n_guesses ELSE 99 END, g.best_mi, g.finished_at
       LIMIT 20`
    ).bind(day).all(),
    loadGame(env, day, playerId),
  ])

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, X: totals.finished - totals.solved }
  for (const r of byGuesses.results) distribution[r.n] = r.count
  const distance = { close: 0, near: 0, far: 0, veryFar: 0 }
  for (const r of byDistance.results) distance[r.band] = r.count

  // Your place among everyone who finished (same order as the board).
  let you = null
  if (mine?.finished) {
    const ahead = await db.prepare(
      `SELECT COUNT(*) AS n FROM games WHERE day = ?1 AND finished = 1 AND (
         solved > ?2
         OR (solved = ?2 AND ?2 = 1 AND n_guesses < ?3)
         OR (solved = ?2 AND (?2 = 0 OR n_guesses = ?3) AND best_mi < ?4)
         OR (solved = ?2 AND (?2 = 0 OR n_guesses = ?3) AND best_mi = ?4 AND finished_at < ?5)
       )`
    ).bind(day, +mine.solved, mine.n_guesses, mine.best_mi, mine.finished_at).first()
    you = { rank: ahead.n + 1, of: totals.finished }
  }

  return json({
    day: puzzle.day,
    number: puzzleNumber(puzzle.day, env.LAUNCH_DAY),
    players: totals.players,
    finished: totals.finished,
    solved: totals.solved,
    distribution,
    distance,
    leaderboard: board.results.map((r, i) => ({
      rank: i + 1,
      nickname: r.nickname,
      guesses: r.n_guesses,
      solved: !!r.solved,
      bestMi: r.best_mi,
      you: r.player_id === playerId,
    })),
    you,
  })
}

const getMe = async (env, req, url) => {
  const playerId = requirePlayer(req, url)
  const [player, games] = await Promise.all([
    env.DB.prepare('SELECT nickname FROM players WHERE id = ?').bind(playerId).first(),
    env.DB.prepare('SELECT day, solved, n_guesses FROM games WHERE player_id = ? AND finished = 1 ORDER BY day')
      .bind(playerId).all(),
  ])
  return json({ nickname: player?.nickname ?? null, stats: playerStats(games.results, dayKey()) })
}

const postMe = async (env, req, url) => {
  const playerId = requirePlayer(req, url)
  const body = await req.json().catch(() => null)
  let nickname
  try {
    nickname = cleanNickname(body?.nickname)
  } catch (e) {
    throw new HttpError(400, e.message)
  }
  await env.DB.prepare(
    `INSERT INTO players (id, nickname, created_at) VALUES (?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET nickname = excluded.nickname`
  ).bind(playerId, nickname, now()).run()
  return getMe(env, req, url)
}

const route = (req, env, url) => {
  const p = url.pathname.replace(/\/+$/, '')
  const m = p.match(/^\/v1\/daily(?:\/(\d{4}-\d{2}-\d{2}))?(?:\/(guess|stats|image\/(\w+)))?$/)
  if (m) {
    const day = m[1] || dayKey()
    const [, , action, kind] = m
    if (!action && req.method === 'GET') return getPuzzle(env, req, url, day)
    if (action === 'guess' && req.method === 'POST' && m[1]) return postGuess(env, req, url, day)
    if (action === 'stats' && req.method === 'GET') return getStats(env, req, url, day)
    if (kind && req.method === 'GET') return getImage(env, req, url, day, kind)
  }
  if (p === '/v1/me' && req.method === 'GET') return getMe(env, req, url)
  if (p === '/v1/me' && req.method === 'POST') return postMe(env, req, url)
  throw new HttpError(404, 'Not found.')
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const url = new URL(req.url)
    let res
    try {
      res = await route(req, env, url)
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e.stack || e)
      res = json({ error: e instanceof HttpError ? e.message : 'Something went wrong.' }, e.status || 500)
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
    return res
  },

  // Just after midnight UTC: choose the new puzzle before anyone asks.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(ensurePuzzle(env, dayKey()))
  },
}
