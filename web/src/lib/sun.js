// Where the sun is, and which parts of the Earth are in twilight or night,
// for the map's day/night shading. Low-precision formulas (good to a few
// tenths of a degree), which is plenty for a world map.

const RAD = Math.PI / 180

/** The point where the sun is directly overhead: { lat, lon } in degrees. */
export const subsolarPoint = (date = new Date()) => {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0 // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD // mean anomaly
  const q = 280.459 + 0.98564736 * d // mean longitude
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * RAD // obliquity
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / RAD
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24 // hours
  let lon = ra - gmst * 15
  lon = ((((lon + 180) % 360) + 360) % 360) - 180
  return { lat: dec, lon }
}

/** Sine of the sun's elevation at (lat, lon), given the subsolar point. */
const sinElevation = (lat, lon, sun) =>
  Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) +
  Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD)

/**
 * The area where the sun is below `altitude` degrees (0 = night, -6 civil,
 * -12 nautical, -18 astronomical twilight) as one GeoJSON polygon. Along each
 * meridian the dark part is a single span of latitudes, so the polygon is the
 * span's southern edge west to east, then its northern edge back.
 */
const darkArea = (sun, altitude, lonStep = 2) => {
  const s = Math.sin(altitude * RAD)
  const south = []
  const north = []
  for (let lon = -180; lon <= 180; lon += lonStep) {
    let lo = null
    let hi = null
    let prevLat = -90
    let prevF = sinElevation(-90, lon, sun) - s
    if (prevF < 0) lo = -90
    for (let lat = -89; lat <= 90; lat++) {
      const f = sinElevation(lat, lon, sun) - s
      if ((prevF < 0) !== (f < 0)) {
        // Interpolate the crossing between the two samples.
        const x = prevLat + (prevF / (prevF - f)) * (lat - prevLat)
        if (f < 0) lo = lo ?? x
        else hi = x
      }
      prevLat = lat
      prevF = f
    }
    if (lo !== null && hi === null) hi = 90
    if (lo === null) {
      // No darkness on this meridian: pinch the polygon at the darkest point.
      lo = hi = Math.max(-90, Math.min(90, -sun.lat))
    }
    south.push([lon, lo])
    north.push([lon, hi])
  }
  const ring = [...south, ...north.reverse(), south[0]]
  return { type: 'Polygon', coordinates: [ring] }
}

// Nested darkness levels; each adds a little more shade.
const LEVELS = [0, -6, -12, -18]

/** FeatureCollection of the night and twilight areas at `date`. */
export const nightFeatures = (date = new Date()) => {
  const sun = subsolarPoint(date)
  return {
    type: 'FeatureCollection',
    features: LEVELS.map((altitude) => ({
      type: 'Feature',
      properties: { altitude },
      geometry: darkArea(sun, altitude),
    })),
  }
}

/** Is it dark (sun below the horizon) at this point right now? */
export const isNight = (lat, lon, date = new Date()) => sinElevation(lat, lon, subsolarPoint(date)) < 0
