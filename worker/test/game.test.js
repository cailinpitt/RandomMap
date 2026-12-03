import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MAX_GUESSES, SOLVE_MI, applyGuess, arrowFor, bearingDeg, candidateStops, cleanNickname, hintsFor,
  hybridUnlocked, milesBetween, playerStats, puzzleNumber, shuffled, wrapLon,
} from '../src/game.js'

const chicago = { lat: 41.8781, lon: -87.6298 }
const stLouis = { lat: 38.627, lon: -90.1994 }
const paris = { lat: 48.8566, lon: 2.3522 }

test('distance and bearing', () => {
  assert.ok(Math.abs(milesBetween(chicago, stLouis) - 262) < 3)
  assert.equal(arrowFor(bearingDeg(chicago, stLouis)), '↙️')
  assert.equal(arrowFor(bearingDeg(stLouis, chicago)), '↗️')
  assert.equal(arrowFor(359), '⬆️')
})

test('puzzle numbers count from launch', () => {
  assert.equal(puzzleNumber('2026-12-04', '2026-12-04'), 1)
  assert.equal(puzzleNumber('2027-01-03', '2026-12-04'), 31)
})

test('a close guess solves; five misses end the game', () => {
  const puzzle = chicago
  let game = { guesses: [], finished: false }
  const near = applyGuess(puzzle, game, { lat: 41.5, lon: -88.5 })
  assert.equal(near.solved, true)
  assert.equal(near.finished, true)
  assert.equal(near.guesses[0].arrow, '🎯')
  assert.throws(() => applyGuess(puzzle, { ...near }, paris), /finished/)

  for (let i = 0; i < MAX_GUESSES; i++) {
    const next = applyGuess(puzzle, game, paris)
    game = { ...game, ...next }
  }
  assert.equal(game.finished, true)
  assert.equal(game.solved, false)
  assert.ok(game.bestMi > SOLVE_MI)
})

test('hints unlock one per guess, the last before the final guess', () => {
  const p = { continent: 'Europe', country: 'France', cc: 'FR', t: 1764763200, lon: 2.35, temp_f: 51.4, elevation_ft: 115 }
  assert.deepEqual(hintsFor(p, 0), [])
  assert.deepEqual(hintsFor(p, 2).map((h) => h.kind), ['continent', 'climate'])
  assert.match(hintsFor(p, 2)[1].text, /51°F and the ground is 115 ft/)
  assert.equal(hintsFor(p, 4).at(-1).text, 'France')
  assert.equal(hintsFor(p, 9).length, MAX_GUESSES - 1)
  assert.equal(hybridUnlocked(2, false), false)
  assert.equal(hybridUnlocked(3, false), true)
  assert.equal(hybridUnlocked(0, true), true)
})

test('candidates skip used, recent, countryless and nearby stops', () => {
  const nowSec = 2_000_000_000
  const old = nowSec - 30 * 86400
  const stops = [
    [1, 0, 0, 'A', 'BR', 'f', old],
    [2, 10, 10, 'B', null, 'f', old],
    [3, 20, 20, 'C', 'FR', 'f', nowSec - 86400],
    [4, chicago.lat, chicago.lon, 'D', 'US', 'w', old],
    [5, stLouis.lat, stLouis.lon, 'E', 'US', 'w', old],
    [6, paris.lat, paris.lon, 'F', 'FR', 'w', old],
  ]
  const got = candidateStops(stops, { used: new Set([1]), recent: [chicago], nowSec }).map((s) => s.n)
  assert.deepEqual(got, [6])
})

test('shuffle keeps every item', () => {
  assert.deepEqual(shuffled([1, 2, 3, 4]).sort(), [1, 2, 3, 4])
})

test('longitudes wrap', () => {
  assert.equal(wrapLon(190), -170)
  assert.equal(wrapLon(-190), 170)
  assert.equal(wrapLon(45), 45)
})

test('nicknames', () => {
  assert.equal(cleanNickname('  Globe   Trotter '), 'Globe Trotter')
  assert.equal(cleanNickname(''), null)
  assert.equal(cleanNickname('Zoë_9'), 'Zoë_9')
  assert.throws(() => cleanNickname('x'))
  assert.throws(() => cleanNickname('<script>'))
})

test('streaks', () => {
  const g = (day, solved, n = 3) => ({ day, solved: solved ? 1 : 0, n_guesses: n })
  const games = [
    g('2026-12-01', true, 2), g('2026-12-02', true), g('2026-12-03', false, 5),
    g('2026-12-05', true), g('2026-12-06', true, 1),
  ]
  const s = playerStats(games, '2026-12-07')
  assert.equal(s.played, 5)
  assert.equal(s.wins, 4)
  assert.equal(s.maxStreak, 2)
  assert.equal(s.currentStreak, 2)
  assert.deepEqual(s.distribution, { 1: 1, 2: 1, 3: 2, 4: 0, 5: 0 })
  assert.equal(playerStats(games, '2026-12-08').currentStreak, 0)
})
