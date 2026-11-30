// Thin wrappers around the Google Maps web APIs (replaces the abandoned
// `googlemaps` npm package). Never log a full URL from here: it carries the key.

const sharp = require('sharp')
const config = require('./config')
const { google } = require('../keys.js')

const STATIC_BASE = 'https://maps.googleapis.com/maps/api/staticmap'

const fmt = (n) => Number(n).toFixed(5)

/**
 * Build a Static Maps URL. `extra` is an array of raw, already-encoded
 * `key=value` strings (markers, paths) since those may repeat.
 */
const staticMapUrl = ({ lat, lon, zoom, maptype, width, height, scale, extra = [] }) => {
  const params = [
    `center=${fmt(lat)},${fmt(lon)}`,
    `zoom=${zoom}`,
    `maptype=${maptype}`,
    `size=${width || config.IMAGE_SIZE}x${height || config.IMAGE_SIZE}`,
    `scale=${scale || config.IMAGE_SCALE}`,
    ...extra,
    `key=${google.key}`,
  ]
  return `${STATIC_BASE}?${params.join('&')}`
}

const fetchBuffer = async (url) => {
  const res = await fetch(url)
  if (!res.ok) {
    // Strip the key before it can end up in a log.
    throw new Error(`HTTP ${res.status} from ${url.split('?')[0]}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

/**
 * How visually interesting an image is: greyscale entropy in bits (0–8).
 * Flat ocean, ice, cloud and the "no imagery" placeholder score low.
 */
const imageScore = async (buffer) => {
  const { entropy } = await sharp(buffer).greyscale().stats()
  return entropy
}

/** Re-encode as JPEG, stepping quality down until it fits Bluesky's limit. */
const toPostableJpeg = async (buffer) => {
  for (const quality of [88, 80, 72, 64, 56]) {
    const out = await sharp(buffer).flatten().jpeg({ quality, mozjpeg: true }).toBuffer()
    if (out.length <= config.MAX_IMAGE_BYTES) return out
  }
  return sharp(buffer).resize(1024).jpeg({ quality: 60, mozjpeg: true }).toBuffer()
}

const fetchMap = async (opts) => fetchBuffer(staticMapUrl(opts))

// --- Geocoding ---------------------------------------------------------------

const GEOCODE_TYPES = 'locality|natural_feature|point_of_interest|administrative_area_level_1'

/** Returns { locality, feature, area, country, countryCode } or null. */
const reverseGeocode = async (lat, lon) => {
  const url =
    'https://maps.googleapis.com/maps/api/geocode/json' +
    `?latlng=${fmt(lat)},${fmt(lon)}&result_type=${encodeURIComponent(GEOCODE_TYPES)}` +
    `&key=${google.key}`
  const res = await fetch(url)
  const json = await res.json()
  if (json.status === 'ZERO_RESULTS' || !json.results?.length) return null
  if (json.status !== 'OK') throw new Error(`Geocode ${json.status}`)

  const out = { locality: null, feature: null, area: null, country: null, countryCode: null }
  for (const comp of json.results[0].address_components) {
    const t = comp.types
    if (t.includes('locality')) out.locality = comp.long_name
    if (t.includes('natural_feature') || t.includes('point_of_interest')) {
      out.feature = out.feature || comp.long_name
    }
    if (t.includes('administrative_area_level_1')) out.area = comp.long_name
    if (t.includes('country')) {
      out.country = comp.long_name
      out.countryCode = comp.short_name
    }
  }
  return out
}

// --- Street View -------------------------------------------------------------

/**
 * Look for an outdoor Street View panorama near a point. The metadata call is
 * free. Returns { panoId, lat, lon, copyright } or null.
 */
const findStreetView = async (lat, lon) => {
  const url =
    'https://maps.googleapis.com/maps/api/streetview/metadata' +
    // The API takes the radius in meters.
    `?location=${fmt(lat)},${fmt(lon)}&radius=${Math.round(config.STREET_VIEW_RADIUS_MI * 1609.344)}` +
    `&source=outdoor&key=${google.key}`
  try {
    const json = await (await fetch(url)).json()
    if (json.status !== 'OK') {
      if (json.status === 'REQUEST_DENIED') {
        console.log('Street View denied — is the Street View Static API enabled for this key?')
      }
      return null
    }
    return {
      panoId: json.pano_id,
      lat: json.location.lat,
      lon: json.location.lng,
      copyright: json.copyright,
    }
  } catch (err) {
    console.log('Street View lookup failed:', err.message)
    return null
  }
}

const fetchStreetView = async (panoId) => {
  const heading = Math.floor(Math.random() * 360)
  const url =
    'https://maps.googleapis.com/maps/api/streetview' +
    `?size=640x640&pano=${encodeURIComponent(panoId)}&heading=${heading}&fov=90&pitch=0` +
    `&return_error_code=true&key=${google.key}`
  return fetchBuffer(url)
}

module.exports = {
  fetchMap,
  fetchStreetView,
  findStreetView,
  imageScore,
  reverseGeocode,
  staticMapUrl,
  toPostableJpeg,
}
