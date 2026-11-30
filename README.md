# RandomMap
<p align="center">
    <a href = "https://bsky.app/profile/arandommap.bsky.social">
        <img src = "./screenshot.png" alt = "Bluesky Screenshot" />
    </a>
</p>

[@arandommap.bsky.social](https://bsky.app/profile/arandommap.bsky.social) is a Bluesky bot that runs every hour on a Raspberry Pi and posts aerial images of the Earth. Inspired by the [Earth View extension for Google Chrome](https://chrome.google.com/webstore/detail/earth-view-from-google-ea/bhloflhklmhfpedakmangadcdofhnnoh?hl=en). I had a five hour layover and decided to be productive.

# How it works
RandomMap **travels**. Each hour it usually moves 50–280 miles on from its last stop, roughly keeping its heading, so over days it crosses deserts, follows coastlines and wanders across continents. About 1 in 8 stops it takes a flight somewhere new, and very rarely it makes a special stop at a famous landmark or the exact opposite side of the Earth.

- **Where:** points are drawn from real land shapes ([Natural Earth](https://www.naturalearthdata.com), in `data/`), weighted by area, so every country and island can come up. Flights sometimes aim near rivers and coastlines.
- **Only interesting imagery:** each satellite image is scored for detail; flat ocean, cloud, ice and "no imagery" tiles are skipped.
- **Each post** has a satellite view, a hybrid view with labels, a locator map showing where on Earth it is, and a Street View photo when one exists nearby. Now and then the post is a zoom-in video from orbit instead.
- **Context:** local time and sunrise/sunset, weather and elevation ([Open-Meteo](https://open-meteo.com)), the nearest Wikipedia article, the distance from the last stop, and milestones like a first visit to a country.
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

The Google key needs the **Maps Static API** and **Geocoding API** enabled, and the **Street View Static API** for the ground-level photos. Open-Meteo and Wikipedia need no key.

## Initial setup
To backfill the stop log from every post the bot has made (so stop counts, country totals and "first visit" milestones are accurate), run once:
```bash
node populate_history.js
```
Stops and run state are stored in `randommap.db` (SQLite, using Node's built-in `node:sqlite`, so Node 22.13+ is needed). If you skip the backfill, the database is seeded from the old `location_history.json` instead.

## Running the bot
```bash
node app.js            # a normal run
node app.js --dry-run  # everything except posting to Bluesky or saving state; images land in ./assets
```
Extra flags for testing: `--video`, `--recap` and `--banner` force those features on for that run. Tunables (probabilities, distances, thresholds) live in `lib/config.js`.

## Map data
`data/` is generated from Natural Earth 1:50m data by `scripts/build_geodata.js`; see that file to regenerate it.

## Backups
`randommap.db` is backed up daily to Cloudflare R2; setup and restore steps are in [docs/BACKUPS.md](docs/BACKUPS.md).
