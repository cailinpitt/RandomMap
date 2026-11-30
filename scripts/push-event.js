#!/usr/bin/env node
// Push one telemetry event to Loki from a shell script:
//   node scripts/push-event.js <kind> '<json object>'
// Best-effort and silent on failure, like lib/telemetry.js.
const { push } = require('../lib/telemetry')

const [kind, json] = process.argv.slice(2)
let event = {}
try {
  event = JSON.parse(json || '{}')
} catch {
  event = { raw: String(json).slice(0, 300) }
}
push(kind || 'event', event).finally(() => process.exit(0))
