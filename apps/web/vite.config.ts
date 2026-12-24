import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const server = 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': server, '/health': server, '/socket.io': { target: server, ws: true } },
  },
  build: { target: 'baseline-widely-available' },
})
