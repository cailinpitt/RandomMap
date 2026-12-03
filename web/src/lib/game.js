// Client for the daily "Guess where" game API (worker/). Players are
// anonymous: a random ID kept in localStorage identifies their games.
const API = (import.meta.env.VITE_GAME_API || 'https://api.randommap.fyi').replace(/\/$/, '')

const PLAYER_KEY = 'daily-player'

export const playerId = () => {
  let id = localStorage.getItem(PLAYER_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(PLAYER_KEY, id)
  }
  return id
}

const call = async (path, { method = 'GET', body } = {}) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'X-Player': playerId(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

/** Image paths in a puzzle are relative to the API. */
export const apiUrl = (path) => (path ? `${API}${path}` : null)

export const loadDaily = (day) => call(day ? `/v1/daily/${day}` : '/v1/daily')
export const sendGuess = (day, lat, lon) => call(`/v1/daily/${day}/guess`, { method: 'POST', body: { lat, lon } })
export const loadDailyStats = (day) => call(`/v1/daily/${day}/stats`)
export const loadMe = () => call('/v1/me')
export const saveNickname = (nickname) => call('/v1/me', { method: 'POST', body: { nickname } })

/** Same bands as the API's share squares. */
export const squareFor = (mi, solveMi = 200) => (mi <= solveMi ? '🟩' : mi <= 750 ? '🟨' : mi <= 2000 ? '🟧' : '🟥')
export const bandColor = (mi, solveMi = 200) =>
  mi <= solveMi ? '#16a34a' : mi <= 750 ? '#eab308' : mi <= 2000 ? '#f97316' : '#dc2626'

export const shareText = (game) => {
  const score = game.solved ? `${game.guesses.length}/${game.maxGuesses}` : `X/${game.maxGuesses}`
  const lines = game.guesses.map((g) => `${squareFor(g.mi, game.solveMi)} ${g.arrow} ${Math.round(g.mi).toLocaleString('en-US')} mi`)
  return [`RandomMap Daily #${game.number} ${score}`, ...lines, 'https://randommap.fyi/daily'].join('\n')
}
