import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // The map library alone is ~1.1 MB; it's split out and only loaded on map pages.
  build: { chunkSizeWarningLimit: 1200 },
  // The data bucket's CORS rules allow this origin, so keep it fixed.
  server: { port: 5179, strictPort: true },
})
