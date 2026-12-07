// Milestone lines for a post: firsts, round numbers and all-time records.
// Pure: app.js gathers what came before (from lib/history.js) and passes it in.

const config = require('./config')
const { num } = require('./text')

const OCEAN = 'Seven seas (open ocean)'

const latText = (lat) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}`
const tempText = (f) => `${num(f)}°F`.replace(/^-/, '−')

/**
 * Returns the milestone lines for this stop, most important first, at most
 * MAX_MILESTONES. Arguments:
 *   n, priorStops       this stop's number, and how many came before it
 *   lat                 the stop's latitude
 *   conditions          { tempF, elevationFt } or null
 *   countryName, continent
 *   newCountry          first visit to this country
 *   usState, newState   { name } of the US state, and whether it's a first
 *   countryCount        countries visited including this stop
 *   stateCount          US states visited including this stop
 *   continentsBefore    Set of continents visited before this stop
 *   records             all-time extremes before this stop (history.records())
 *   tripEnd             { route, stopOfTrip } when this stop finishes a trip
 */
const buildMilestones = ({
  n,
  priorStops,
  lat,
  conditions,
  countryName,
  continent,
  newCountry,
  usState,
  newState,
  countryCount,
  stateCount,
  continentsBefore = new Set(),
  records = {},
  tripEnd = null,
}) => {
  const out = []
  if (n % 1000 === 0) out.push(`🎉 Stop #${num(n)}!`)
  if (tripEnd) out.push(`🏁 Made it to ${tripEnd.route.end}! ${tripEnd.route.name} took ${tripEnd.stopOfTrip} stops`)
  if (newCountry) out.push(`🆕 First visit to ${countryName}!`)
  if (newState) out.push(`🆕 First visit to ${usState.name}!`)
  // Antarctica is a country and a continent; the country line covers it.
  if (priorStops && continent && continent !== OCEAN && !continentsBefore.has(continent) && continent !== countryName) {
    out.push(`🌐 First time in ${continent}!`)
  }
  if (newCountry && countryCount % config.COUNTRY_MILESTONE_EVERY === 0) {
    out.push(`🎉 ${num(countryCount)} countries visited!`)
  }
  if (newState && stateCount === 50) out.push('🇺🇸 All 50 states visited!')

  if (priorStops >= config.RECORD_MIN_STOPS) {
    if (records.maxLat != null && lat > records.maxLat) out.push(`⬆️ Farthest north yet: ${latText(lat)}`)
    if (records.minLat != null && lat < records.minLat) out.push(`⬇️ Farthest south yet: ${latText(lat)}`)
    const elev = conditions?.elevationFt
    if (elev != null && records.maxElevationFt != null && elev > records.maxElevationFt) {
      out.push(`🏔️ Highest stop yet: ${num(elev)} ft`)
    }
    const t = conditions?.tempF
    if (t != null && records.minTempF != null && t < records.minTempF) out.push(`🥶 Coldest stop yet: ${tempText(t)}`)
    if (t != null && records.maxTempF != null && t > records.maxTempF) out.push(`🥵 Hottest stop yet: ${tempText(t)}`)
  }
  return out.slice(0, config.MAX_MILESTONES)
}

module.exports = { buildMilestones }
