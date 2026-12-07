const test = require('node:test')
const assert = require('node:assert/strict')
const { buildMilestones } = require('../lib/milestones')

const base = {
  n: 5001,
  priorStops: 5000,
  lat: 10,
  conditions: { tempF: 70, elevationFt: 500 },
  countryName: 'Chile',
  continent: 'South America',
  newCountry: false,
  usState: null,
  newState: false,
  countryCount: 120,
  stateCount: 30,
  continentsBefore: new Set(['South America', 'Europe']),
  records: { maxLat: 80, minLat: -70, maxElevationFt: 15000, minTempF: -40, maxTempF: 115 },
}

test('an ordinary stop has no milestones', () => {
  assert.deepEqual(buildMilestones(base), [])
})

test('records: north, south, highest, coldest, hottest', () => {
  assert.deepEqual(buildMilestones({ ...base, lat: 81.25 }), ['⬆️ Farthest north yet: 81.3°N'])
  assert.deepEqual(buildMilestones({ ...base, lat: -71 }), ['⬇️ Farthest south yet: 71.0°S'])
  assert.deepEqual(buildMilestones({ ...base, conditions: { tempF: -41, elevationFt: 15500 } }), [
    '🏔️ Highest stop yet: 15,500 ft',
    '🥶 Coldest stop yet: −41°F',
  ])
  assert.deepEqual(buildMilestones({ ...base, conditions: { tempF: 120 } }), ['🥵 Hottest stop yet: 120°F'])
})

test('records wait for enough history', () => {
  assert.deepEqual(buildMilestones({ ...base, n: 51, priorStops: 50, lat: 81.25 }), [])
})

test('new country, new continent and a round country count', () => {
  assert.deepEqual(
    buildMilestones({ ...base, newCountry: true, countryName: 'Kenya', continent: 'Africa', countryCount: 125 }),
    ['🆕 First visit to Kenya!', '🌐 First time in Africa!', '🎉 125 countries visited!']
  )
})

test('Antarctica the country covers Antarctica the continent', () => {
  assert.deepEqual(
    buildMilestones({ ...base, newCountry: true, countryName: 'Antarctica', continent: 'Antarctica', countryCount: 121 }),
    ['🆕 First visit to Antarctica!']
  )
})

test('the 50th state', () => {
  assert.deepEqual(
    buildMilestones({ ...base, newState: true, usState: { name: 'Hawaii' }, stateCount: 50 }),
    ['🆕 First visit to Hawaii!', '🇺🇸 All 50 states visited!']
  )
})

test('at most three, most important first', () => {
  const out = buildMilestones({
    ...base,
    n: 6000,
    newCountry: true,
    countryName: 'Kenya',
    continent: 'Africa',
    countryCount: 125,
    tripEnd: { route: { name: 'Cape to Cairo', end: 'Cairo' }, stopOfTrip: 31 },
  })
  assert.deepEqual(out, ['🎉 Stop #6,000!', '🏁 Made it to Cairo! Cape to Cairo took 31 stops', '🆕 First visit to Kenya!'])
})
