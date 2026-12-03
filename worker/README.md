# Daily game API

The backend for [randommap.fyi/daily](https://randommap.fyi/daily), "Guess where": a Cloudflare Worker with a D1 database, served at `api.randommap.fyi`.

Each UTC day the Worker picks one of the bot's past stops (at least 14 days old, never used before, and at least 300 miles from the last two weeks of puzzles). Everyone gets that stop's satellite image and five map guesses. Each guess returns its distance and a compass arrow, and each miss unlocks a hint: the continent, then the time of day plus the weather and elevation, then the labeled hybrid view, then the country. A guess within 200 miles solves the puzzle. The rules live in `src/game.js`.

The Worker owns every game: guesses are checked on the server, and the answer, the hybrid image and the stop number stay there until a player finishes or the day ends. Images are proxied, so their URLs don't name the stop. Players are anonymous: the site keeps a random UUID in localStorage, and players can set a nickname for the leaderboard.

Stop data and images are read from the public data bucket (`DATA_BASE`, https://data.randommap.fyi), so the Worker needs no R2 binding and runs the same way locally.

## Setup (once)

```bash
cd worker
npm ci
npx wrangler login
npx wrangler d1 create randommap-game   # copy the database_id into wrangler.toml
npm run db:remote                        # create the tables
npm run deploy                           # also attaches api.randommap.fyi
```

Before launch, set `LAUNCH_DAY` in `wrangler.toml` to the UTC date of puzzle #1. A cron trigger picks each day's stop at 00:00 UTC. If the cron hasn't run yet, the first request of the day picks it.

## Development

```bash
npm run db:local   # once: tables in the local D1 (.wrangler/)
npm run dev        # http://localhost:8787
npm test           # game rules
```

To point the site at the local Worker, run it with `VITE_GAME_API=http://localhost:8787 npm run dev` from `web/`. To allow more local origins, add `ALLOWED_ORIGINS="http://localhost:5179,..."` to `worker/.dev.vars`.

## API

| | |
|---|---|
| `GET /v1/daily` | today's puzzle and your game |
| `GET /v1/daily/:day` | a puzzle and your game; past days include the answer |
| `POST /v1/daily/:day/guess` | `{ lat, lon }`, today only |
| `GET /v1/daily/:day/image/satellite` | the puzzle image |
| `GET /v1/daily/:day/image/hybrid?p=<player>` | the labeled view, once unlocked |
| `GET /v1/daily/:day/stats` | players, solve rate, guess distribution, top 20, your rank |
| `GET /v1/me`, `POST /v1/me` | your nickname (`{ nickname }`) and lifetime stats (streaks) |

Send your player ID as `X-Player`.
