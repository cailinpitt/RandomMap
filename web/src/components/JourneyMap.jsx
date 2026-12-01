import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import { useDark } from '../lib/theme.js'

export const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}

// How many recent legs get the bold route line.
const ROUTE_LEGS = 40
// Bio colors for the last 8 stops, newest first.
const RECENT_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#475569', '#475569']

// Points along the great circle from a to b, so flights draw as arcs.
const greatCircle = (a, b, steps = 48) => {
  const toRad = Math.PI / 180
  const [φ1, λ1, φ2, λ2] = [a.lat * toRad, a.lon * toRad, b.lat * toRad, b.lon * toRad]
  const d =
    2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2))
  if (d === 0) return [[a.lon, a.lat]]
  const pts = []
  let prevLon = null
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2)
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2)
    const z = A * Math.sin(φ1) + B * Math.sin(φ2)
    let lon = Math.atan2(y, x) / toRad
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) / toRad
    // Keep the line continuous across the antimeridian.
    if (prevLon !== null) while (lon - prevLon > 180) lon -= 360
    if (prevLon !== null) while (prevLon - lon > 180) lon += 360
    prevLon = lon
    pts.push([lon, lat])
  }
  return pts
}

const routeFeatures = (stops) => {
  const recent = stops.slice(-ROUTE_LEGS - 1)
  const features = []
  for (let i = 1; i < recent.length; i++) {
    const a = recent[i - 1]
    const b = recent[i]
    const walk = b.leg === 'walk'
    features.push({
      type: 'Feature',
      properties: { walk, age: recent.length - 1 - i },
      geometry: { type: 'LineString', coordinates: walk ? greatCircle(a, b, 4) : greatCircle(a, b) },
    })
  }
  return { type: 'FeatureCollection', features }
}

const pointFeatures = (stops) => ({
  type: 'FeatureCollection',
  features: stops.map((s) => ({
    type: 'Feature',
    properties: { n: s.n },
    geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  })),
})

const recentFeatures = (stops) => ({
  type: 'FeatureCollection',
  features: stops
    .slice(-8)
    .reverse()
    .map((s, i) => ({
      type: 'Feature',
      properties: { n: s.n, color: RECENT_COLORS[i] },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
})

const addLayers = (map, stops, dark) => {
  map.addSource('stops', { type: 'geojson', data: pointFeatures(stops) })
  map.addSource('route', { type: 'geojson', data: routeFeatures(stops) })
  map.addSource('recent', { type: 'geojson', data: recentFeatures(stops) })

  map.addLayer({
    id: 'stops',
    type: 'circle',
    source: 'stops',
    paint: {
      // Teal: stands out from the grey basemap and the red route.
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 2, 5, 3.5, 9, 6],
      'circle-color': dark ? '#2dd4bf' : '#0f766e',
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.55, 6, 0.9],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 1, 0, 4, 0.75],
      'circle-stroke-color': dark ? '#0d1117' : '#ffffff',
    },
  })
  map.addLayer({
    id: 'route-flight',
    type: 'line',
    source: 'route',
    filter: ['!', ['get', 'walk']],
    layout: { 'line-cap': 'round' },
    paint: {
      'line-color': '#d9480f',
      'line-width': 1.5,
      'line-dasharray': [2, 3],
      'line-opacity': ['interpolate', ['linear'], ['get', 'age'], 0, 0.85, ROUTE_LEGS, 0.15],
    },
  })
  map.addLayer({
    id: 'route-walk',
    type: 'line',
    source: 'route',
    filter: ['get', 'walk'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#d9480f',
      'line-width': 3,
      'line-opacity': ['interpolate', ['linear'], ['get', 'age'], 0, 0.95, ROUTE_LEGS, 0.2],
    },
  })
  map.addLayer({
    id: 'recent',
    type: 'circle',
    source: 'recent',
    paint: {
      'circle-radius': 6,
      'circle-color': ['get', 'color'],
      'circle-stroke-width': 2,
      'circle-stroke-color': dark ? '#0d1117' : '#ffffff',
    },
  })
}

/** "You are here" dot for the near-me feature. */
const youEl = () => {
  const el = document.createElement('div')
  el.className = 'h-4 w-4 rounded-full bg-sky-500 ring-4 ring-sky-500/30 border-2 border-white shadow pointer-events-none'
  el.title = 'You'
  return el
}

const nearMeLine = (nearMe, stops) => {
  const stop = nearMe && stops.find((s) => s.n === nearMe.n)
  return {
    type: 'FeatureCollection',
    features: stop
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: greatCircle(nearMe, stop) } }]
      : [],
  }
}

/** Pulsing marker element for the selected stop. */
const pulseEl = () => {
  const el = document.createElement('div')
  el.className = 'relative h-4 w-4 pointer-events-none'
  el.innerHTML =
    '<span class="absolute inset-0 rounded-full bg-route animate-ping2"></span>' +
    '<span class="absolute inset-0 rounded-full bg-route ring-2 ring-white dark:ring-gh-canvas shadow"></span>'
  return el
}

/**
 * The journey map. `stops` is the whole journey (oldest first), `selected`
 * the stop to center on, `padding` keeps it clear of the panel/sheet.
 */
export default function JourneyMap({ stops, selected, onSelect, padding, nearMe, cooperative }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const youRef = useRef(null)
  const nearMeRef = useRef(nearMe)
  nearMeRef.current = nearMe
  const dark = useDark()
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  // Create the map once.
  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current,
      style: dark ? MAP_STYLES.dark : MAP_STYLES.light,
      center: [selected?.lon ?? 0, selected?.lat ?? 20],
      zoom: 4,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      // On phones the map sits in a scrolling page: one finger scrolls the
      // page, two fingers move the map.
      cooperativeGestures: !!cooperative,
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
    mapRef.current = map

    for (const layer of ['stops', 'recent']) {
      map.on('click', layer, (e) => onSelectRef.current?.(e.features[0].properties.n))
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''))
    }
    return () => map.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // (Re)add our layers whenever the style loads (first load and theme switches).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !stops) return
    const add = () => {
      if (!map.getSource('stops')) addLayers(map, stops, dark)
      if (!map.getSource('nearme')) {
        map.addSource('nearme', { type: 'geojson', data: nearMeLine(nearMeRef.current, stops) })
        map.addLayer(
          {
            id: 'nearme',
            type: 'line',
            source: 'nearme',
            layout: { 'line-cap': 'round' },
            paint: { 'line-color': '#0ea5e9', 'line-width': 2, 'line-dasharray': [1, 2] },
          },
          'recent'
        )
      }
    }
    if (map.isStyleLoaded()) add()
    map.on('style.load', add)
    return () => map.off('style.load', add)
  }, [stops, dark])

  // Theme switch.
  const firstTheme = useRef(true)
  useEffect(() => {
    if (firstTheme.current) {
      firstTheme.current = false
      return
    }
    mapRef.current?.setStyle(dark ? MAP_STYLES.dark : MAP_STYLES.light)
  }, [dark])

  // "Near me": your dot plus a dashed line to the closest stop.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !stops) return
    if (nearMe) {
      if (!youRef.current) youRef.current = new maplibregl.Marker({ element: youEl() })
      youRef.current.setLngLat([nearMe.lon, nearMe.lat]).addTo(map)
    } else {
      youRef.current?.remove()
    }
    map.getSource('nearme')?.setData(nearMeLine(nearMe, stops))
  }, [nearMe, stops])

  // Follow the selected stop.
  const first = useRef(true)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !selected) return
    if (!markerRef.current) markerRef.current = new maplibregl.Marker({ element: pulseEl() })
    markerRef.current.setLngLat([selected.lon, selected.lat]).addTo(map)

    if (nearMe && nearMe.n === selected.n) {
      // Frame you and your closest stop together.
      map.fitBounds(
        [
          [Math.min(nearMe.lon, selected.lon), Math.min(nearMe.lat, selected.lat)],
          [Math.max(nearMe.lon, selected.lon), Math.max(nearMe.lat, selected.lat)],
        ],
        { padding: { top: 90, bottom: 70, left: 70, right: 70, ...padding }, maxZoom: 9 }
      )
      return
    }

    if (first.current && stops) {
      // First view: the last few stops, so the recent route is in context.
      first.current = false
      const idx = stops.findIndex((s) => s.n === selected.n)
      const around = stops.slice(Math.max(0, idx - 5), idx + 1)
      const lons = around.map((s) => s.lon)
      const lats = around.map((s) => s.lat)
      const spread = Math.max(...lons) - Math.min(...lons)
      if (around.length > 1 && spread < 60) {
        map.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: { top: 60, bottom: 60, left: 60, right: 60, ...padding }, maxZoom: 7, duration: 0 }
        )
      } else {
        map.jumpTo({ center: [selected.lon, selected.lat], zoom: 5, padding })
      }
      return
    }
    map.flyTo({ center: [selected.lon, selected.lat], zoom: Math.max(map.getZoom(), 5), padding, speed: 1.4 })
  }, [selected, stops, padding, nearMe])

  return <div ref={container} className="absolute inset-0" />
}
