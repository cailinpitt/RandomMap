# Monitoring

Every run of `app.js`, and every database backup, pushes one JSON event to
Grafana Cloud Loki. The "RandomMap — health" dashboard is LogQL over those
events; there's no separate exporter or cron job.

## Setup

Put the Loki credentials in `grafana.json` (gitignored, chmod 600) at the repo
root:

```json
{ "lokiUrl": "https://logs-prod-XXX.grafana.net", "user": "<instance id>", "apiKey": "<token with logs:write>" }
```

Without the file, telemetry is a no-op. `node app.js --dry-run` prints the
event instead of pushing it.

## Events

Stream labels: `{job="randommap", kind="run"}` and `{job="randommap", kind="backup"}`. Every event carries `ts` (ms since epoch).

### `kind="run"` (from `app.js`, one per run, pushed in a `finally`)

| Field | Meaning |
|---|---|
| `outcome` | `posted`, `no_imagery` (no candidate passed the detail check in `MAX_LOCATION_TRIES`), or `error` |
| `stage` | How far the run got: `start`, `login`, `find`, `context`, `media`, `post`, `record`, `replies`, `profile`, `recap`, `done`. On an error, where it happened |
| `error` | First line of the error, if any. A run can be `posted` with an error from a later stage (profile, recap) |
| `duration_s` | Run time |
| `tries`, `rejected_plain`, `fetch_failures` | Candidate stops tried, rejected as too plain, and satellite fetches that failed |
| `usage` | Calls this run: `google_static`, `google_streetview_meta` (free), `google_streetview_image`, `google_errors`, `openmeteo`(`_errors`), `wikipedia`(`_errors`). Places are named offline (`lib/places.js`), so there is no geocoding |
| `n`, `countries_total` | Stop number and countries visited so far |
| `leg`, `leg_mi`, `landmark` | How it got here (`walk`, `ferry`, `flight`, `landmark`, `antipode`, `start`) and how far |
| `lat`, `lon`, `location`, `country`, `country_code`, `continent`, `remote`, `town` | Where; `town` is whether the offline nearest-town lookup found one |
| `zoom`, `score` | Satellite zoom and image detail (entropy, bits) |
| `image_count`, `views_posted`, `views_failed` | Images built for the stop (the post has the first; the rest go in a reply), and whether that reply went out |
| `video_attempted`, `video_posted`, `video_failed` | Whether a zoom-in video reply was attempted and posted |
| `streetview`, `article`, `weather` | Whether the post got a Street View photo, a Wikipedia article, and weather |
| `new_country`, `banner_rebuilt`, `recap_posted` | Milestones and extra work this run |
| `milestones` | How many milestone lines the post had |
| `trip`, `trip_event` | The themed trip this stop was on, and what happened to it: `start`, `continue`, `end`, `abandon` (it flew off instead), or null |
| `revisit_of`, `revisit_posted`, `revisit_failed` | The old stop this one came back near, and whether the side-by-side reply went out |
| `temp_f`, `elevation_ft` | Conditions at the stop |

### `kind="backup"` (from `scripts/backup-db.sh`)

`ok`, `exit`, `stage` (`start`, `lock`, `snapshot`, `integrity`, `compress`,
`upload`, `done`), `stops`, `bytes` (compressed), `duration_s`.

## What "wrong" looks like

- no `run` event for 70+ minutes (cron, the Pi or the network is down; a hung
  run also shows up here, since the event is pushed when the run ends)
- `outcome="error"`, or several `no_imagery` runs in a row
- `google_errors` > 0 (quota, billing or key problems), or Static Maps calls
  well above the usual ~3-4 per run (~15 on video runs)
- no `backup` event with `ok=true` in 26 hours
