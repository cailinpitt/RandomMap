// MapLibre 6 runs its tile worker from a separate file, which a bundler has to
// be told about. Import maplibregl from here so the worker URL is always set.
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'

maplibregl.setWorkerUrl(workerUrl)

export default maplibregl
