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
//   --at=LAT,LON[,ZOOM]  go to this exact spot (testing; pair with --dry-run)

const fs = require('fs-extra')
const config = require('./lib/config')
const { cleanup, getRandomIntInRange, sleep } = require('./util')
const { createClient } = require('./lib/bluesky')
const { buildBanner } = require('./lib/banner')
const { getArticle, getConditions } = require('./lib/context')
const {
  fetchMap,
  fetchStreetView,
  findStreetView,
  imageScore,
  toPostableJpeg,
} = require('./lib/google')
const { haversineMi } = require('./lib/geo')
const {
  addVisit,
  continentsVisited,
  countriesVisited,
  getState,
  lastUsed,
  nearestVisit,
  recent,
  records,
  setState,
  setViewsUri,
  statesVisited,
  visitCount,
} = require('./lib/history')
const { advanceTrip, candidates, isOverland, legFrom } = require('./lib/journey')
const { buildMilestones } = require('./lib/milestones')
const { buildSideBySide } = require('./lib/revisit')
const { countryAt } = require('./lib/land')
const { nearestTown } = require('./lib/places')
const { passportState } = require('./lib/states')
const { buildRecap, markRecapDone, pruneThumbs, recapDue, saveThumb } = require('./lib/recap')
const { VIEWS_TEXT, buildBio, buildPost, describePlace, distanceText, monthYear, num, stopLink, toRichText } = require('./lib/text')
const { buildZoomVideo, hasFfmpeg } = require('./lib/video')
const { buildCrossfade, findThenNow } = require('./lib/thenNow')
const telemetry = require('./lib/telemetry')

const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')

const client = createClient({ dryRun: DRY_RUN })

// One telemetry event per run, filled in as the run progresses and pushed in
// the finally below (docs/MONITORING.md). `stage` is where we are, so a crash
// says where it happened.
const runEvent = { outcome: 'error', stage: 'start', tries: 0, rejected_plain: 0, fetch_failures: 0 }

// Returns true when the profile banner is due for a rebuild, advancing (and
// persisting) the run counter. The banner is a Static Maps request and the
// journey only moves one stop per run, so it's rebuilt every few runs.
const bannerRebuildDue = (force = false) => {
  if (force || args.has('--banner')) {
    if (!DRY_RUN) setState('runsSinceBanner', 0)
    return true
  }
  // No state yet → treat as due.
  const runsSinceBanner = getState('runsSinceBanner', config.BANNER_REBUILD_EVERY - 1) + 1
  const due = runsSinceBanner >= config.BANNER_REBUILD_EVERY
  if (!DRY_RUN) setState('runsSinceBanner', due ? 0 : runsSinceBanner)
  return due
}

// Each reply returns its { uri, cid } so the next can chain under it, or null.

// The other images (labels, locator, street), straight under the satellite post.
const postViewsReply = async ({ images, posted }) => {
  try {
    const root = { uri: posted.uri, cid: posted.cid }
    const reply = await client.post({
      text: VIEWS_TEXT,
      facets: [],
      embed: await client.imagesEmbed(images),
      reply: { root, parent: root },
    })
    runEvent.views_posted = true
    return reply
  } catch (err) {
    runEvent.views_failed = true
    console.log('Views reply failed:', err.message)
    return null
  }
}

const postVideoReply = async ({ lat, lon, zoom, place, posted, parent }) => {
  runEvent.video_attempted = true
  if (!(await hasFfmpeg())) {
    runEvent.video_failed = true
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
    const root = { uri: posted.uri, cid: posted.cid }
    const reply = await client.post({
      text: '🎬 Zooming in from orbit',
      facets: [],
      embed,
      reply: { root, parent: parent ? { uri: parent.uri, cid: parent.cid } : root },
    })
    runEvent.video_posted = true
    return reply
  } catch (err) {
    runEvent.video_failed = true
    console.log('Video reply failed:', err.message)
    return null
  }
}

// Then-and-now crossfade, as a reply, only when the place visibly changed.
// `parent` is what it replies under: the last reply so far (so the thread reads
// post → views → zoom → then/now).
const postThenNowReply = async ({ lat, lon, zoom, place, posted, parent }) => {
  runEvent.thennow_checked = true
  try {
    console.log('Checking then and now...')
    const pair = await findThenNow(lat, lon, zoom)
    if (!pair) return
    if (!(await hasFfmpeg())) {
      console.log('ffmpeg not installed, skipping then/now')
      return
    }
    const video = await buildCrossfade(pair, config.ASSET_DIR)
    const embed = await client.videoEmbed({
      ...video,
      alt: `Satellite imagery of ${place.label} in ${pair.thenYear}, fading to ${pair.nowYear}`,
    })
    const root = { uri: posted.uri, cid: posted.cid }
    const reply = await client.post({
      text: `🕰️ Then and now: ${pair.thenYear} → ${pair.nowYear}\n${pair.credit}`,
      facets: [],
      embed,
      reply: { root, parent: parent ? { uri: parent.uri, cid: parent.cid } : root },
    })
    runEvent.thennow_posted = true
    runEvent.thennow_source = pair.source
    runEvent.thennow_years = `${pair.thenYear}-${pair.nowYear}`
    return reply
  } catch (err) {
    runEvent.thennow_failed = true
    console.log('Then/now reply failed:', err.message)
    return null
  }
}

// "Been here before": the old stop's image beside this one's, as a reply at
// the end of the thread (under `parent`, the last reply, if any).
const postRevisitReply = async ({ revisit, satelliteJpeg, posted, parent }) => {
  try {
    const pair = await buildSideBySide(revisit.visit.n, satelliteJpeg)
    if (!pair) {
      console.log(`No archived image for stop #${revisit.visit.n}, skipping revisit reply`)
      return null
    }
    await fs.writeFile(config.ASSET_DIR + 'revisit.jpg', pair.buffer)
    const when = monthYear(revisit.visit.timestamp)
    const embed = await client.imagesEmbed([
      {
        ...pair,
        alt: `Two satellite images side by side: stop #${num(revisit.visit.n)} (${revisit.visit.locationName}) in ${when} on the left, and this stop, ${distanceText(revisit.mi)} away, on the right`,
      },
    ])
    const root = { uri: posted.uri, cid: posted.cid }
    const { text, facets } = toRichText([
      { text: '📍 Been here before: ' },
      stopLink(revisit.visit.n),
      { text: `, ${when} (left), and now (right)` },
    ])
    const reply = await client.post({
      text,
      facets,
      embed,
      reply: { root, parent: parent ? { uri: parent.uri, cid: parent.cid } : root },
    })
    runEvent.revisit_posted = true
    return reply
  } catch (err) {
    runEvent.revisit_failed = true
    console.log('Revisit reply failed:', err.message)
    return null
  }
}

/** Try candidate stops until one has interesting imagery. `lastTwo` is oldest first. */
const findStop = async (lastTwo, options) => {
  const at = process.argv.find((a) => a.startsWith('--at='))
  const gen = at
    ? (function* () {
        const [lat, lon, zoom] = at.slice(5).split(',').map(Number)
        while (true) yield { lat, lon, zoom: zoom || undefined, leg: 'flight', country: countryAt(lat, lon) }
      })()
    : candidates(lastTwo, options)
  for (let attempt = 1; attempt <= config.MAX_LOCATION_TRIES; attempt++) {
    const stop = gen.next().value
    runEvent.tries = attempt
    const zoom = stop.zoom || getRandomIntInRange(...config.ZOOM_RANGE)
    const label = stop.landmark || stop.country?.name || 'unknown'
    const trip = stop.trip ? ` [trip: ${stop.trip}${stop.tripStart ? ', start' : ''}]` : ''
    console.log(`Try ${attempt}: ${stop.leg} → ${label} (${stop.lat.toFixed(4)}, ${stop.lon.toFixed(4)}) z${zoom}${trip}`)

    let satellite
    try {
      satellite = await fetchMap({ lat: stop.lat, lon: stop.lon, zoom, maptype: 'satellite' })
    } catch (err) {
      runEvent.fetch_failures++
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
    runEvent.rejected_plain++
    console.log(`  Too plain (entropy ${score.toFixed(2)} < ${min}), trying another spot...`)
    await sleep(2000)
  }
  return null
}

// Bluesky link facets as stored with the stop: [{ start, end, uri }].
const linksOf = (facets) =>
  facets.flatMap((f) =>
    f.features
      .filter((x) => x.$type === 'app.bsky.richtext.facet#link')
      .map((x) => ({ start: f.index.byteStart, end: f.index.byteEnd, uri: x.uri }))
  )

const run = async () => {
  cleanup(config.ASSET_DIR)
  fs.ensureDirSync(config.ASSET_DIR)
  runEvent.stage = 'login'
  await client.login()

  runEvent.stage = 'find'
  const priorStops = visitCount()
  const lastTwo = recent(2).reverse()
  const trip = getState('trip', null)
  const found = await findStop(lastTwo, {
    trip,
    usedLandmarks: lastUsed('landmark'),
    usedTrips: lastUsed('trip'),
  })
  if (!found) {
    runEvent.outcome = 'no_imagery'
    console.log('No location with good imagery after retries, aborting run')
    return
  }
  const { stop, zoom, score } = found
  const { lat, lon } = stop

  // Imagery is confirmed — name the place (offline) and fetch the rest.
  runEvent.stage = 'context'
  const country = stop.country || countryAt(lat, lon)
  const town = nearestTown(lat, lon)
  const [conditions, article, pano, hybrid, locator] = await Promise.all([
    getConditions(lat, lon),
    getArticle(lat, lon, town),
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

  // Trip progress, and whether this is near an old stop.
  const tripStep = advanceTrip(trip, stop, n)
  if (tripStep.event) console.log(`Trip ${tripStep.route?.id}: ${tripStep.event}`)
  const revisit = priorStops ? nearestVisit(lat, lon, config.REVISIT_MAX_MI, n - config.REVISIT_MIN_STOPS_AGO) : null
  if (revisit) console.log(`Near stop #${revisit.visit.n} (${revisit.mi.toFixed(1)} mi)`)

  // Milestones
  const key = countryCode || countryName
  const countries = countriesVisited()
  const newCountry = !!(priorStops && key && !countries.has(key))
  // US states too (the passport has a stamp for each). The first stop in the
  // US ever is already a new country, so it doesn't also count as a new state.
  const usState = passportState(lat, lon, countryCode)
  const states = statesVisited()
  const newState = !!(usState && !newCountry && priorStops && !states.has(usState.postal))
  const milestones = buildMilestones({
    n,
    priorStops,
    lat,
    conditions,
    countryName,
    continent,
    newCountry,
    usState,
    newState,
    countryCount: countries.size + (newCountry ? 1 : 0),
    stateCount: states.size + (newState ? 1 : 0),
    continentsBefore: continentsVisited(),
    records: records(),
    tripEnd: tripStep.event === 'end' ? tripStep : null,
  })

  const { text, facets } = buildPost({
    place, stop, countryCode, continent, conditions, article, leg, from, milestones,
    trip: tripStep, revisit,
  })

  // --- Media -------------------------------------------------------------------
  runEvent.stage = 'media'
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

  runEvent.stage = 'post'
  // The satellite image goes out alone; the other views follow in a reply.
  const [satellite, ...views] = images
  const posted = await client.post({ text, facets, embed: await client.imagesEmbed([satellite]) })
  runEvent.outcome = 'posted'
  const onTrip = ['start', 'continue', 'end'].includes(tripStep.event)
  Object.assign(runEvent, {
    n,
    leg: from ? stop.leg : 'start',
    leg_mi: leg ? Math.round(leg.mi) : null,
    landmark: stop.landmark || null,
    zoom,
    score: Math.round(score * 100) / 100,
    lat: Math.round(lat * 1e4) / 1e4,
    lon: Math.round(lon * 1e4) / 1e4,
    location: place.label,
    country: countryName,
    country_code: countryCode,
    continent,
    remote: !!place.remote,
    town: !!town,
    new_country: newCountry,
    us_state: usState?.postal || null,
    new_state: newState,
    milestones: milestones.length,
    trip: onTrip ? stop.trip : null,
    trip_event: tripStep.event,
    revisit_of: revisit?.visit.n ?? null,
    image_count: images.length,
    streetview: images.length > 3,
    article: !!article,
    weather: !!conditions,
    temp_f: conditions?.tempF ?? null,
    elevation_ft: conditions?.elevationFt != null ? Math.round(conditions.elevationFt) : null,
  })

  // --- Record the stop, straight after the post --------------------------------
  // Before any slow extras (videos take minutes), so a crash or reboot after
  // posting can't leave a live post the database doesn't know about.
  runEvent.stage = 'record'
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
    weatherCode: conditions?.weatherCode ?? null,
    isDay: conditions ? conditions.isDay : null,
    localTime: conditions ? new Date(conditions.localNow).toISOString().slice(0, 16) : null,
    articleTitle: article?.title || null,
    articleUrl: article?.url || null,
    streetview: images.length > 3,
    trip: onTrip ? stop.trip : null,
    revisitOf: revisit?.visit.n ?? null,
    postText: text,
    postLinks: linksOf(facets),
  }
  const recentVisits = [visit, ...recent(config.JOURNEY_LENGTH - 1)]
  if (key) countries.add(key)
  runEvent.countries_total = countries.size
  if (!DRY_RUN) {
    addVisit(visit)
    setState('trip', tripStep.state)
    await saveThumb(n, satelliteJpeg)
    pruneThumbs()
  } else {
    console.log('\nVisit record:', JSON.stringify(visit))
    console.log('Trip state:', JSON.stringify(tripStep.state))
  }

  // --- Replies: other views, zoom-in video, then and now, been here before ------
  // Each goes under the one before. A failure here never affects the main post.
  runEvent.stage = 'replies'
  let last = await postViewsReply({ images: views, posted })
  if (last && !DRY_RUN) setViewsUri(n, last.uri)
  if (args.has('--video') || Math.random() < config.VIDEO_PROBABILITY) {
    last = (await postVideoReply({ lat, lon, zoom, place, posted, parent: last })) || last
  }
  last = (await postThenNowReply({ lat, lon, zoom, place, posted, parent: last })) || last
  if (revisit) await postRevisitReply({ revisit, satelliteJpeg, posted, parent: last })

  // --- Profile -----------------------------------------------------------------
  runEvent.stage = 'profile'
  const description = buildBio({
    continent,
    recentVisits,
    totalStops: n,
    countryCount: countries.size,
  })
  let banner = null
  // Rebuild early after a jump (flight, landmark, antipode) so the banner
  // doesn't keep showing the old region for up to BANNER_REBUILD_EVERY hours.
  const jumped = !isOverland(visit.leg)
  if (bannerRebuildDue(jumped)) {
    console.log(`Rebuilding journey banner (${recentVisits.length} stops)`)
    banner = await buildBanner(recentVisits)
    await fs.writeFile(config.ASSET_DIR + 'banner.jpg', banner)
  }
  await client.updateProfile({ avatar: satelliteJpeg, banner, description })
  runEvent.banner_rebuilt = !!banner
  runEvent.stage = 'recap'

  // --- Weekly recap ------------------------------------------------------------
  if (args.has('--recap') || recapDue()) {
    const recap = await buildRecap()
    if (recap) {
      recap.images.forEach((img, i) => fs.writeFileSync(`${config.ASSET_DIR}recap${i + 1}.jpg`, img.buffer))
      await client.post({ text: recap.text, facets: recap.facets, embed: await client.imagesEmbed(recap.images) })
      runEvent.recap_posted = true
      if (!DRY_RUN) markRecapDone()
    } else {
      console.log('Not enough stops this week for a recap')
    }
  }
}

const main = async () => {
  const started = Date.now()
  try {
    await run()
    runEvent.stage = 'done'
  } catch (err) {
    // A failure after the post (profile, recap) still counts as posted, with
    // the error and stage recorded.
    if (runEvent.outcome !== 'posted') runEvent.outcome = 'error'
    runEvent.error = String(err?.message || err).split('\n')[0].slice(0, 300)
    console.error(err)
    process.exitCode = 1
  } finally {
    runEvent.duration_s = Math.round((Date.now() - started) / 100) / 10
    runEvent.usage = { ...telemetry.usage }
    await telemetry.push('run', runEvent, { dryRun: DRY_RUN })
  }
}

main()
