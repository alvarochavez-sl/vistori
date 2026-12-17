import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo /api se reenvía a FastAPI (mismo origen: la cookie de sesión viaja sola).
// En Docker VITE_API_PROXY apunta al servicio api-dev.
const apiTarget = process.env.VITE_API_PROXY ?? 'http://localhost:8001'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    rolldownOptions: {
      output: {
        // Librerías aparte: cambian poco y el navegador las conserva en caché entre versiones
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            { name: 'mantine', test: /node_modules[\\/]@mantine[\\/]/ },
            { name: 'vendor', test: /node_modules[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    // Docker Desktop en Windows no propaga los eventos de archivo del volumen: se sondea
    watch: process.env.VITE_POLL === 'true' ? { usePolling: true, interval: 300 } : undefined,
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
})
