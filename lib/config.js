// Tunables in one place. Every Google call is billed (or counts against the
// free tier), so the per-run probabilities below also control cost.

module.exports = {
  // --- Paths -----------------------------------------------------------------
  ASSET_DIR: './assets/',
  DB_FILE: './randommap.db', // SQLite: every stop + run state
  LEGACY_HISTORY_FILE: './location_history.json', // pre-SQLite format, imported once
  THUMB_DIR: './archive/thumbs/', // small copies for the weekly collage
  THUMB_KEEP_DAYS: 21,

  // --- Imagery ---------------------------------------------------------------
  // Static Maps caps `size` at 640x640; scale=2 doubles the pixels to 1280.
  IMAGE_SIZE: 640,
  IMAGE_SCALE: 2,
  ZOOM_RANGE: [11, 15],
  LOCATOR_ZOOM: 4,
  // Bluesky rejects image blobs over ~1MB.
  MAX_IMAGE_BYTES: 950 * 1024,
  // Max locations to try per run before giving up (each try = 1 Static Maps call).
  MAX_LOCATION_TRIES: 8,
  // Minimum greyscale entropy (bits) for a satellite image to count as
  // "interesting". Flat ocean, ice, cloud and "no imagery" tiles score low.
  MIN_IMAGE_ENTROPY: 5.5,

  // --- Place names ---------------------------------------------------------
  // Within this distance of a town, the headline names it ("12 mi NW of
  // Kovel, Ukraine"); farther out it's "Somewhere remote in <country>".
  NEAR_TOWN_MAX_MI: 40,

  // --- Street View -----------------------------------------------------------
  // The metadata lookup is free; only the image itself is billed.
  STREET_VIEW_RADIUS_MI: 2,

  // --- Journey ---------------------------------------------------------------
  FLIGHT_PROBABILITY: 0.12,
  SPECIAL_PROBABILITY: 0.01,
  WALK_MI: [50, 280],
  // Of flights, how many aim near a river or coastline instead of anywhere on land.
  FEATURE_BIAS: 0.35,
  // Continents keep land-area odds except for these multipliers (Antarctica is
  // ~9% of land but mostly blank ice).
  CONTINENT_WEIGHT: { Antarctica: 0.5 },
  MAX_ABS_LAT: 82, // Static Maps (Web Mercator) can't show the poles
  // When every walk direction is sea, take a ferry to the nearest land roughly
  // ahead instead of flying somewhere random. Farther than this, it flies.
  FERRY_MAX_MI: 400,

  // --- Trips -----------------------------------------------------------------
  // Of flights, how many start a themed trip (lib/trips.js): fly to its start,
  // then walk toward each waypoint in turn. ~1 trip every ~3 days.
  TRIP_PROBABILITY: 0.25,
  TRIP_WALK_MI: [60, 180], // shorter steps than a free walk, to follow the route
  TRIP_WAYPOINT_MI: 60, // a waypoint counts as reached within this distance
  TRIP_ARRIVE_MI: 40, // the trip is over within this distance of its end
  TRIP_MAX_STOPS: 80, // give up on a trip that's taking far too long

  // --- Been here before ------------------------------------------------------
  // A stop this close to an old one (at least this many stops ago, so not the
  // same stretch of walk) gets a line and a then/now side-by-side reply.
  REVISIT_MAX_MI: 25,
  REVISIT_MIN_STOPS_AGO: 48,
  // Archived post images (scripts/sync-media.js), for the old stop's picture.
  MEDIA_BASE: 'https://data.randommap.fyi',
  // The website; "stop #1,234" links to <SITE_URL>/stop/1234.
  SITE_URL: 'https://randommap.fyi',

  // --- Milestones ------------------------------------------------------------
  // Records ("farthest north yet") only count once there's history to beat.
  RECORD_MIN_STOPS: 200,
  COUNTRY_MILESTONE_EVERY: 25,
  MAX_MILESTONES: 3, // per post, most important first

  // --- Zoom video ------------------------------------------------------------
  // Probability a run also replies to its own post with a zoom-in video. Each
  // video costs ~10 extra Static Maps calls and needs ffmpeg installed.
  VIDEO_PROBABILITY: 1 / 12,
  VIDEO_START_ZOOM: 3,
  VIDEO_SIZE: 720,
  VIDEO_FPS: 30,
  VIDEO_FRAMES_PER_LEVEL: 24,
  VIDEO_HOLD_SECONDS: 2,

  // --- Then and now ----------------------------------------------------------
  // Crossfade reply showing the stop years apart, only when it visibly changed.
  THEN_NOW_MIN_YEARS: 3,
  // Sources tried in order. EOX (10 m Sentinel-2) is supported but off: at
  // that resolution year-to-year processing differences swamp real change,
  // so its change gate mostly passes noise. Add 'eox' to try it anyway.
  THEN_NOW_SOURCES: ['wayback'],
  // A pair counts as changed if detail grew by this factor (new buildings,
  // roads, clearing) ...
  THEN_NOW_MIN_GROWTH: 1.15,
  // ... or this fraction of strong edges moved (a river changing course).
  THEN_NOW_MIN_SHIFT: 0.5,

  // --- Weekly recap ----------------------------------------------------------
  RECAP_DAY: 0, // Sunday (Pi local time)
  RECAP_HOUR: 18, // first run at/after this hour posts the recap

  // --- Profile ---------------------------------------------------------------
  BANNER_REBUILD_EVERY: 4,
  JOURNEY_LENGTH: 8,

  // --- Per-continent flavor --------------------------------------------------
  // Keys match Natural Earth's CONTINENT values.
  CONTINENTS: {
    'North America': {
      label: 'North America',
      emojis: ['🌎', '🍔', '🏈', '🍿', '🐕', '🦅', '🌲', '🏔️', '🦬', '🌵'],
    },
    'South America': {
      label: 'South America',
      emojis: ['🌎', '⚽️', '🏊', '🌮', '🌯', '🦜', '☕', '🦙', '🌴', '🐆'],
    },
    Europe: {
      label: 'Europe',
      emojis: ['🌍', '⚽️', '💶', '🚲', '🍝', '🏰', '🍺', '🎨', '⚓', '🧀'],
    },
    Africa: {
      label: 'Africa',
      emojis: ['🌍', '🐘', '🦒', '🌊', '🍗', '🦁', '🦓', '🌅', '🥁', '🦏'],
    },
    Asia: {
      label: 'Asia',
      emojis: ['🌏', '🚄', '🍜', '🥟', '🏯', '🐼', '🍛', '🎎', '🐅'],
    },
    Oceania: {
      label: 'Oceania',
      emojis: ['🐨', '🦘', '🌏', '♨️', '🏜️', '🪃', '🦎', '🏖️', '🐊', '🌊'],
    },
    Antarctica: {
      label: 'Antarctica',
      emojis: ['🧊', '☃️', '🥌', '⛸️', '🏂', '🐧', '🌨️', '🦭', '⛷️'],
    },
    'Seven seas (open ocean)': {
      label: 'the middle of the ocean',
      emojis: ['🏝️', '🌊', '🐋', '🐢', '🐬', '⛵', '🐚', '🦀'],
    },
  },
}
