// Rebuild the stop history in randommap.db from the bot's entire Bluesky post
// history, so stop counts, country totals and "first visit" milestones are
// accurate.
//
//   node populate_history.js           # refuses if the database already has stops
//   node populate_history.js --force   # replace them
//
// Old posts don't carry weather/elevation, so those fields stay null.

const { AtpAgent } = require('@atproto/api')
const { bluesky } = require('./keys.js')
const config = require('./lib/config')
const { cleanLegacyName, replaceAll, visitCount } = require('./lib/history')
const { countryAt } = require('./lib/land')
const { VIEWS_TEXT } = require('./lib/text')

const agent = new AtpAgent({ service: bluesky.service })

// Coordinates are always on their own line as "lat, lon" with decimals, which
// keeps this from matching things like "8,412 mi" elsewhere in the post.
const COORDS = /^(-?\d+\.\d+), (-?\d+\.\d+)$/m

const parsePost = (text) => {
  const coords = text.match(COORDS)
  if (!coords) return null // recaps and anything else that isn't a stop
  const lat = parseFloat(coords[1])
  const lon = parseFloat(coords[2])
  if (Number.isNaN(lat) || Number.isNaN(lon)) return null

  // Headline is the first line, minus any trailing flag emoji.
  const title = text.split('\n')[0].replace(/[\u{1F1E6}-\u{1F1FF}]{2}\s*$/u, '').trim()
  let locationName = null
  let region = null
  const remote = title.match(/^(?:Somewhere near )?Somewhere remote in (.+)$/)
  const near = title.match(/^Somewhere near (.+)$/)
  // The earliest posts only named the continent: "Somewhere in Asia".
  const continentOnly = title.match(/^Somewhere in (.+)$/)
  if (remote) locationName = `Remote ${remote[1]}`
  else if (near) locationName = cleanLegacyName(near[1])
  else if (continentOnly) region = continentOnly[1]

  return { lat, lon, locationName, region, remote: !!remote || !!region }
}

const populate = async () => {
  if (visitCount() > 0 && !process.argv.includes('--force')) {
    console.error(`${config.DB_FILE} already has ${visitCount()} stops; pass --force to replace them.`)
    process.exit(1)
  }

  await agent.login(bluesky)
  console.log(`Fetching all posts from @${bluesky.identifier}...`)

  const found = []
  const viewsByRoot = new Map() // post uri -> the reply with its other images
  let cursor
  do {
    const { data } = await agent.getAuthorFeed({
      actor: agent.assertDid,
      limit: 100,
      cursor,
      filter: 'posts_with_replies',
    })
    for (const item of data.feed) {
      if (item.reason) continue // reposts
      if (item.post.author.did !== agent.assertDid) continue
      const { reply, text, embed } = item.post.record
      if (reply) {
        if (text === VIEWS_TEXT && embed?.images) viewsByRoot.set(reply.root.uri, item.post.uri)
        continue
      }
      const parsed = parsePost(text || '')
      if (!parsed) continue
      found.push({
        ...parsed,
        timestamp: new Date(item.post.record.createdAt).getTime(),
        uri: item.post.uri,
      })
    }
    cursor = data.cursor
    process.stdout.write(`\r  ${found.length} stops so far`)
  } while (cursor)
  console.log()

  found.sort((a, b) => a.timestamp - b.timestamp)
  const visits = found.map((v, i) => {
    const country = countryAt(v.lat, v.lon)
    return {
      n: i + 1,
      lat: v.lat,
      lon: v.lon,
      locationName:
        v.locationName ||
        (country ? `Remote ${country.name}` : v.region) ||
        'Unknown location',
      remote: v.remote,
      country: country?.name ?? null,
      countryCode: country?.iso2 ?? null,
      continent: country?.continent ?? null,
      // Before journey mode every stop was an independent jump.
      leg: i === 0 ? 'start' : 'flight',
      timestamp: v.timestamp,
      uri: v.uri,
      viewsUri: viewsByRoot.get(v.uri) ?? null,
    }
  })

  replaceAll(visits)
  const countries = new Set(visits.map((v) => v.countryCode || v.country).filter(Boolean))
  console.log(`Saved ${visits.length} stops (${countries.size} countries & territories) to ${config.DB_FILE}`)
}

if (require.main === module) {
  populate().catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
}

module.exports = { parsePost }
