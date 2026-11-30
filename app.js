// RandomMap: posts an aerial image of somewhere on Earth every hour, travelling
// a continuous journey across the planet.
//
// History and run state live in randommap.db (SQLite).
//
// Flags:
//   --dry-run       do everything except write to Bluesky or local state;
//                   images are left in ./assets for inspection
//   --video         force the zoom-in video reply this run
//   --recap         force the weekly recap this run
//   --banner        force a banner rebuild this run

const fs = require('fs-extra')
const config = require('./lib/config')
const { cleanup, getRandomIntInRange, sleep } = require('./util')
const { createClient } = require('./lib/bluesky')
const { buildBanner } = require('./lib/banner')
const { getConditions, getNearbyArticle } = require('./lib/context')
const {
  fetchMap,
  fetchStreetView,
  findStreetView,
  imageScore,
  toPostableJpeg,
} = require('./lib/google')
const { haversineMi } = require('./lib/geo')
const { addVisit, countriesVisited, getState, recent, setState, visitCount } = require('./lib/history')
const { candidates, legFrom } = require('./lib/journey')
const { countryAt } = require('./lib/land')
const { nearestTown } = require('./lib/places')
const { buildRecap, markRecapDone, pruneThumbs, recapDue, saveThumb } = require('./lib/recap')
const { buildBio, buildPost, describePlace, distanceText, num } = require('./lib/text')
const { buildZoomVideo, hasFfmpeg } = require('./lib/video')

const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')

const client = createClient({ dryRun: DRY_RUN })

// Returns true when the profile banner is due for a rebuild, advancing (and
// persisting) the run counter. The banner is a Static Maps request and the
// journey only moves one stop per run, so it's rebuilt every few runs.
const bannerRebuildDue = () => {
  if (args.has('--banner')) return true
  // No state yet → treat as due.
  const runsSinceBanner = getState('runsSinceBanner', config.BANNER_REBUILD_EVERY - 1) + 1
  const due = runsSinceBanner >= config.BANNER_REBUILD_EVERY
  if (!DRY_RUN) setState('runsSinceBanner', due ? 0 : runsSinceBanner)
  return due
}

const postVideoReply = async ({ lat, lon, zoom, place, posted }) => {
  if (!(await hasFfmpeg())) {
    console.log('ffmpeg not installed, skipping video')
    return
  }
  try {
    console.log('Building zoom-in video...')
    const video = await buildZoomVideo({ lat, lon, zoom, workDir: config.ASSET_DIR })
    console.log(`  Video: ${(video.buffer.length / 1e6).toFixed(1)} MB`)
    const embed = await client.videoEmbed({
      ...video,
      alt: `Satellite zoom from orbit down to ${place.label}`,
    })
    const parent = { uri: posted.uri, cid: posted.cid }
    await client.post({
      text: '🎬 Zooming in from orbit',
      facets: [],
      embed,
      reply: { root: parent, parent },
    })
  } catch (err) {
    console.log('Video reply failed:', err.message)
  }
}

/** Try candidate stops until one has interesting imagery. `lastTwo` is oldest first. */
const findStop = async (lastTwo) => {
  const gen = candidates(lastTwo)
  for (let attempt = 1; attempt <= config.MAX_LOCATION_TRIES; attempt++) {
    const stop = gen.next().value
    const zoom = stop.zoom || getRandomIntInRange(...config.ZOOM_RANGE)
    const label = stop.landmark || stop.country?.name || 'unknown'
    console.log(`Try ${attempt}: ${stop.leg} → ${label} (${stop.lat.toFixed(4)}, ${stop.lon.toFixed(4)}) z${zoom}`)

    let satellite
    try {
      satellite = await fetchMap({ lat: stop.lat, lon: stop.lon, zoom, maptype: 'satellite' })
    } catch (err) {
      console.log('  Satellite fetch failed:', err.message)
      await sleep(2000)
      continue
    }

    const score = await imageScore(satellite)
    // Landmarks are hand-picked; only reject them if there's no imagery at all.
    const min = stop.leg === 'landmark' ? 2 : config.MIN_IMAGE_ENTROPY
    if (score >= min) {
      console.log(`  Accepted (entropy ${score.toFixed(2)})`)
      return { stop, zoom, satellite, score }
    }
    console.log(`  Too plain (entropy ${score.toFixed(2)} < ${min}), trying another spot...`)
    await sleep(2000)
  }
  return null
}

const run = async () => {
  cleanup(config.ASSET_DIR)
  fs.ensureDirSync(config.ASSET_DIR)
  await client.login()

  const priorStops = visitCount()
  const lastTwo = recent(2).reverse()
  const found = await findStop(lastTwo)
  if (!found) {
    console.log('No location with good imagery after retries, aborting run')
    return
  }
  const { stop, zoom, score } = found
  const { lat, lon } = stop

  // Imagery is confirmed — name the place (offline) and fetch the rest.
  const country = stop.country || countryAt(lat, lon)
  const town = nearestTown(lat, lon)
  const [conditions, article, pano, hybrid, locator] = await Promise.all([
    getConditions(lat, lon),
    getNearbyArticle(lat, lon),
    findStreetView(lat, lon),
    fetchMap({ lat, lon, zoom, maptype: 'hybrid' }),
    fetchMap({
      lat,
      lon,
      zoom: config.LOCATOR_ZOOM,
      maptype: 'terrain',
      extra: [`markers=color:red%7C${lat.toFixed(5)},${lon.toFixed(5)}`],
    }),
  ])

  const continent = country?.continent || 'Seven seas (open ocean)'
  const countryName = country?.name || null
  const countryCode = country?.iso2 || null
  const place = describePlace(country, town, continent)
  const from = lastTwo[lastTwo.length - 1]
  const leg = legFrom(from, stop)
  const n = priorStops + 1

  // Milestones
  const milestones = []
  const key = countryCode || countryName
  const countries = countriesVisited()
  if (priorStops && key && !countries.has(key)) {
    milestones.push(`🆕 First visit to ${countryName}!`)
  }
  if (n % 1000 === 0) milestones.push(`🎉 Stop #${num(n)}!`)

  const { text, facets } = buildPost({
    place, stop, countryCode, continent, conditions, article, leg, from, milestones,
  })

  // --- Media -------------------------------------------------------------------
  const satelliteJpeg = await toPostableJpeg(found.satellite)
  await fs.writeFile(config.ASSET_DIR + 'satellite.jpg', satelliteJpeg)

  const images = [
    { buffer: satelliteJpeg, alt: `Satellite view of ${place.label}` },
    { buffer: await toPostableJpeg(hybrid), alt: `Satellite view of ${place.label} with roads and place names` },
    { buffer: await toPostableJpeg(locator), alt: `Terrain map with a pin showing where ${place.label} is` },
  ].map((img) => ({ ...img, width: 1280, height: 1280 }))

  if (pano) {
    try {
      const sv = await fetchStreetView(pano.panoId)
      const away = haversineMi(lat, lon, pano.lat, pano.lon)
      images.push({
        buffer: await toPostableJpeg(sv),
        width: 640,
        height: 640,
        alt: `Street-level photo ${distanceText(away)} from the spot. ${pano.copyright || ''}`.trim(),
      })
    } catch (err) {
      console.log('Street View image failed:', err.message)
    }
  }
  for (const [i, img] of images.entries()) {
    await fs.writeFile(`${config.ASSET_DIR}image${i + 1}.jpg`, img.buffer)
  }

  const posted = await client.post({ text, facets, embed: await client.imagesEmbed(images) })

  // --- Record the stop (only once the post succeeded) ---------------------------
  const visit = {
    n,
    lat,
    lon,
    locationName: place.label,
    remote: place.remote,
    country: countryName,
    countryCode,
    continent,
    leg: from ? stop.leg : 'start',
    legMi: leg ? Math.round(leg.mi) : null,
    landmark: stop.landmark || null,
    zoom,
    score: Math.round(score * 100) / 100,
    tempF: conditions?.tempF ?? null,
    elevationFt: conditions?.elevationFt != null ? Math.round(conditions.elevationFt) : null,
    timestamp: Date.now(),
    uri: posted?.uri || null,
  }
  // --- Zoom-in video, as a reply under the image post ---------------------------
  // Bluesky posts can't mix images and video, so the video goes in a reply.
  // A failure here never affects the main post.
  if (args.has('--video') || Math.random() < config.VIDEO_PROBABILITY) {
    await postVideoReply({ lat, lon, zoom, place, posted })
  }

  const recentVisits = [visit, ...recent(config.JOURNEY_LENGTH - 1)]
  if (key) countries.add(key)
  if (!DRY_RUN) {
    addVisit(visit)
    await saveThumb(n, satelliteJpeg)
    pruneThumbs()
  } else {
    console.log('\nVisit record:', JSON.stringify(visit))
  }

  // --- Profile -----------------------------------------------------------------
  const description = buildBio({
    continent,
    recentVisits,
    totalStops: n,
    countryCount: countries.size,
  })
  let banner = null
  if (bannerRebuildDue()) {
    console.log(`Rebuilding journey banner (${recentVisits.length} stops)`)
    banner = await buildBanner(recentVisits)
    await fs.writeFile(config.ASSET_DIR + 'banner.jpg', banner)
  }
  await client.updateProfile({ avatar: satelliteJpeg, banner, description })

  // --- Weekly recap ------------------------------------------------------------
  if (args.has('--recap') || recapDue()) {
    const recap = await buildRecap()
    if (recap) {
      recap.images.forEach((img, i) => fs.writeFileSync(`${config.ASSET_DIR}recap${i + 1}.jpg`, img.buffer))
      await client.post({ text: recap.text, facets: recap.facets, embed: await client.imagesEmbed(recap.images) })
      if (!DRY_RUN) markRecapDone()
    } else {
      console.log('Not enough stops this week for a recap')
    }
  }
}

run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
