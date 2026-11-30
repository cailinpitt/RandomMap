// Spherical geometry helpers. Angles in degrees unless noted.

const EARTH_RADIUS_MI = 3958.8
const toRad = (d) => (d * Math.PI) / 180
const toDeg = (r) => (r * 180) / Math.PI

const normalizeLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180

const haversineMi = (lat1, lon1, lat2, lon2) => {
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Initial bearing from point 1 to point 2, 0–360 (0 = north).
const bearing = (lat1, lon1, lat2, lon2) => {
  const φ1 = toRad(lat1)
  const φ2 = toRad(lat2)
  const Δλ = toRad(lon2 - lon1)
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return (toDeg(Math.atan2(y, x)) + 360) % 360
}

// Point reached by travelling `mi` miles from (lat, lon) along `bearingDeg`.
const destination = (lat, lon, bearingDeg, mi) => {
  const δ = mi / EARTH_RADIUS_MI
  const θ = toRad(bearingDeg)
  const φ1 = toRad(lat)
  const λ1 = toRad(lon)
  const φ2 = Math.asin(
    Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ)
  )
  const λ2 =
    λ1 +
    Math.atan2(
      Math.sin(θ) * Math.sin(δ) * Math.cos(φ1),
      Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2)
    )
  return { lat: toDeg(φ2), lon: normalizeLon(toDeg(λ2)) }
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const compass = (bearingDeg) => COMPASS[Math.round(bearingDeg / 45) % 8]

const antipode = (lat, lon) => ({ lat: -lat, lon: normalizeLon(lon + 180) })

// Uniformly random point on the sphere (equal-area), limited to |lat| <= maxAbsLat.
const randomSpherePoint = (maxAbsLat = 90) => {
  const zMax = Math.sin(toRad(maxAbsLat))
  const z = (Math.random() * 2 - 1) * zMax
  return { lat: toDeg(Math.asin(z)), lon: Math.random() * 360 - 180 }
}

// --- Web Mercator fitting ----------------------------------------------------

const mercY = (lat) => {
  const s = Math.sin(toRad(Math.max(-85, Math.min(85, lat))))
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) // 0 (north) .. 1 (south)
}
const invMercY = (y) => toDeg(Math.atan(Math.sinh(Math.PI * (1 - 2 * y))))

/**
 * Center + zoom that fits all points in a width x height (logical px) Static
 * Map, handling the antimeridian: if the points sit on both sides of ±180°,
 * the smaller wrap-around span is used instead of the long way round.
 */
const fitView = (points, width, height, { padding = 0.75, maxZoom = 9, topInset = 0 } = {}) => {
  // `topInset` reserves px above the highest point (e.g. for map pin heads).
  // Longitude: find the largest gap between sorted longitudes; the view spans
  // everything except that gap.
  const lons = points.map((p) => p.lon).sort((a, b) => a - b)
  let gapStart = lons[lons.length - 1]
  let gap = lons[0] + 360 - gapStart
  for (let i = 1; i < lons.length; i++) {
    if (lons[i] - lons[i - 1] > gap) {
      gap = lons[i] - lons[i - 1]
      gapStart = lons[i - 1]
    }
  }
  const lonSpan = 360 - gap
  const west = gapStart + gap // eastern end of the gap is the view's west edge
  const centerLon = normalizeLon(west + lonSpan / 2)

  const ys = points.map((p) => mercY(p.lat))
  const yMin = Math.min(...ys)
  const yMax = Math.max(...ys)
  // At zoom z the world is 256 * 2^z px wide (and tall, in Mercator y).
  const usableH = height - topInset
  const zx = lonSpan > 0 ? Math.log2((width * padding * 360) / (256 * lonSpan)) : maxZoom
  const zy = yMax > yMin ? Math.log2((usableH * padding) / (256 * (yMax - yMin))) : maxZoom
  const zoom = Math.max(1, Math.min(maxZoom, Math.floor(Math.min(zx, zy))))

  // Shift the center north by half the inset so the points sit lower in frame.
  const shift = topInset / 2 / (256 * 2 ** zoom)
  const centerLat = invMercY((yMin + yMax) / 2 - shift)

  // `fits` is false when even zoom 1 can't hold every point in frame.
  return { lat: centerLat, lon: centerLon, zoom, fits: Math.min(zx, zy) >= 1 }
}

module.exports = {
  antipode,
  bearing,
  compass,
  destination,
  fitView,
  haversineMi,
  normalizeLon,
  randomSpherePoint,
}
