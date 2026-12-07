# RandomMap
<p align="center">
    <a href = "https://bsky.app/profile/randommap.fyi">
        <img src = "./screenshot.png" alt = "Bluesky Screenshot" />
    </a>
</p>

[@randommap.fyi](https://bsky.app/profile/randommap.fyi) is a Bluesky bot that runs every hour on a Raspberry Pi and posts aerial images of the Earth. Inspired by the [Earth View extension for Google Chrome](https://chrome.google.com/webstore/detail/earth-view-from-google-ea/bhloflhklmhfpedakmangadcdofhnnoh?hl=en). I had a five hour layover and decided to be productive.

# How it works
RandomMap **travels**. Each hour it usually moves 50–280 miles on from its last stop, roughly keeping its heading, so over days it crosses deserts, follows coastlines and wanders across continents. When the way ahead is all sea it takes a ferry to the nearest land. About 1 in 8 stops it takes a flight somewhere new, and very rarely it makes a special stop at a famous landmark (least recently visited first) or the exact opposite side of the Earth.

- **Trips:** about 1 flight in 4 goes to the start of a themed trip (`lib/trips.js`: following the Nile, Route 66, the Silk Road…). It then walks from waypoint to waypoint, with a "🗺️ Following the Nile, stop 3: 412 mi to the Mediterranean" line, until it reaches the end, usually 10–50 stops later.
- **Been here before:** a stop within 25 miles of an old one (at least two days back) says so, and gets a reply with the old stop's image next to the new one.

- **Where:** points are drawn from real land shapes ([Natural Earth](https://www.naturalearthdata.com), in `data/`), weighted by area, so every country and island can come up. Flights sometimes aim near rivers and coastlines.
- **Only interesting imagery:** each satellite image is scored for detail; flat ocean, cloud, ice and "no imagery" tiles are skipped.
- **Each post** has a satellite view, a hybrid view with labels, a locator map showing where on Earth it is, and a Street View photo when one exists nearby. About 1 in 12 posts also gets a reply with a zoom-in video from orbit down to the spot (Bluesky posts can't mix images and video).
- **Place names:** each stop is named by its nearest town ("Somewhere 12 mi NW of Kovel, Ukraine"), or "Somewhere remote in <country>" plus the nearest town when nothing is within 40 miles.
- **Context:** local time and sunrise/sunset, weather and elevation ([Open-Meteo](https://open-meteo.com)), the nearest Wikipedia article, the distance from the last stop, and milestones (`lib/milestones.js`): a first visit to a country, US state or continent, every 25 countries, all 50 states, a finished trip, and records like farthest north, highest, coldest and hottest yet.
- **Profile:** the avatar is the latest image, the bio lists the recent journey and running totals, and the banner is a map of the recent route.
- **Weekly recap:** on Sunday evening it posts a collage of the week's best images, a route map, and stats.

All measurements are imperial.

# Run
Requires Node 22.13+. Run `npm ci` to install dependencies. For the zoom-in videos, install ffmpeg too (`sudo apt install ffmpeg`); without it, videos are skipped.

Create a `keys.js` file with your Bluesky and Google API keys:
```js
const google = {
  key: '...',
};

const bluesky = {
  identifier: '....',
  password: '...',
  service: 'https://bsky.social',
};

module.exports = {
  google,
  bluesky
};
```

The Google key needs the **Maps Static API** enabled, and the **Street View Static API** for the ground-level photos. Place names are worked out offline, so the Geocoding API isn't used. Open-Meteo and Wikipedia need no key.

## Initial setup
To backfill the stop log from every post the bot has made (so stop counts, country totals and "first visit" milestones are accurate), run once:
```bash
node populate_history.js
```
Stops and run state are stored in `randommap.db` (SQLite, using Node's built-in `node:sqlite`, so Node 22.13+ is needed). Each stop also keeps its post text and links, weather, local time, Wikipedia article and trip, so the website doesn't need Bluesky for them; new columns are added to an existing database automatically. If you skip the backfill, the database is seeded from the old `location_history.json` instead.

## Running the bot
```bash
node app.js            # a normal run
node app.js --dry-run  # everything except posting to Bluesky or saving state; images land in ./assets
```
Extra flags for testing: `--video`, `--recap` and `--banner` force those features on for that run, and `--at=LAT,LON[,ZOOM]` goes to an exact spot. Tunables (probabilities, distances, thresholds) live in `lib/config.js`.

The stop is saved to the database right after the post goes up, before the slower video replies, so a crash or reboot mid-run can't lose it.

## Tests
```bash
npm test
```
Covers post text (trimming, link offsets, place names), the journey (walks and ferries land on land, trips advance and finish), milestones and the database. No network or API keys needed.

## Map data
`data/` is generated by `scripts/build_geodata.js` (see that file to regenerate it) from:
- [Natural Earth](https://www.naturalearthdata.com) 1:50m countries, rivers and coastlines (public domain)
- [GeoNames](https://www.geonames.org) towns of 1,000+ people, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Monitoring
Each run and each backup pushes one event to Grafana Cloud Loki for the health dashboard; setup and the event fields are in [docs/MONITORING.md](docs/MONITORING.md).

## Website
[randommap.fyi](https://randommap.fyi) follows the journey: the current stop, a page for every stop, and a passport of countries visited. The site is in `web/` (Vite, React, Tailwind, MapLibre) and is deployed to GitHub Pages by `.github/workflows/pages.yml` when `web/` changes.

Its data and media live in the `randommap-data` R2 bucket, served at `data.randommap.fyi`:
- `scripts/sync-media.js` archives each stop's images and video replies from Bluesky (originals, WebP web versions and thumbnails).
- `scripts/export-web.js` writes the journey JSON the site reads.
- `scripts/publish-web.sh` runs both and uploads what changed; cron runs it after each post.

The daily game, [randommap.fyi/daily](https://randommap.fyi/daily), has its own backend: a Cloudflare Worker and a D1 database in `worker/` (see [worker/README.md](worker/README.md)).

For local development, `node scripts/export-web.js` writes data into `web/public/data`, then `cd web && npm run dev`.

## Backups
`randommap.db` is backed up daily to Cloudflare R2; setup and restore steps are in [docs/BACKUPS.md](docs/BACKUPS.md).
