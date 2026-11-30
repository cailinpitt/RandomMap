// Run telemetry for the Grafana dashboard. Each run (and each backup) pushes
// one JSON line to Grafana Cloud Loki under {job="randommap", kind=...}; the
// dashboard is LogQL over those lines (docs/MONITORING.md).
//
// Credentials live in ./grafana.json (gitignored):
//   { "lokiUrl": "https://logs-prod-XXX.grafana.net", "user": "<id>", "apiKey": "<token>" }
// Missing file → telemetry is a no-op. Nothing is ever pushed on --dry-run.
// A telemetry failure never affects the run.

const fs = require('fs-extra')
const path = require('path')

const CREDS_FILE = path.join(__dirname, '..', 'grafana.json')

// Per-run counters of external calls, by service. Google SKUs are billed
// separately, so they're counted separately.
const usage = {
  google_static: 0, // Maps Static API (satellite/hybrid/terrain tiles, video frames, banner, recap map)
  google_streetview_meta: 0, // Street View metadata (free)
  google_streetview_image: 0, // Street View Static API image
  google_errors: 0, // non-OK responses from any Google call
  openmeteo: 0,
  openmeteo_errors: 0,
  wikipedia: 0,
  wikipedia_errors: 0,
  wayback: 0, // Esri Wayback config, tilemap, metadata and tile requests (free)
  wayback_errors: 0,
  eox: 0, // EOX Sentinel-2 cloudless tiles (free)
  eox_errors: 0,
}

const count = (key, n = 1) => {
  usage[key] = (usage[key] || 0) + n
}

const loadCreds = () => {
  try {
    const c = JSON.parse(fs.readFileSync(CREDS_FILE, 'utf8'))
    return c.lokiUrl && c.user && c.apiKey ? c : null
  } catch {
    return null
  }
}

/** Push one event to Loki. Resolves either way; never throws. */
const push = async (kind, fields, { dryRun = false } = {}) => {
  // `ts` (ms) lets the dashboard show "time since" with unwrap.
  const event = { ts: Date.now(), ...fields }
  if (dryRun) {
    console.log(`\n--- DRY RUN: telemetry (${kind}) ---\n${JSON.stringify(event)}`)
    return
  }
  const creds = loadCreds()
  if (!creds) return
  const body = {
    streams: [
      {
        stream: { job: 'randommap', kind },
        values: [[`${Date.now()}000000`, JSON.stringify(event)]],
      },
    ],
  }
  try {
    const res = await fetch(`${creds.lokiUrl}/loki/api/v1/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${creds.user}:${creds.apiKey}`).toString('base64')}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) console.log(`Telemetry push failed: HTTP ${res.status}`)
  } catch (err) {
    console.log('Telemetry push failed:', err.message)
  }
}

module.exports = { count, push, usage }
