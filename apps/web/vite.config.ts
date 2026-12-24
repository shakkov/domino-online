import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Другие порты нужны, когда рядом уже работает ещё одна копия.
const server = `http://127.0.0.1:${process.env.PORT ?? 3000}`

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/api': server,
      '/billing-test': server,
      '/health': server,
      '/socket.io': { target: server, ws: true },
    },
  },
  build: { target: 'baseline-widely-available' },
})
