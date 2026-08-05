import { defineConfig } from 'vite'

// Proxy /api requests to backend at port 3000 to avoid CORS during dev
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      }
    }
  }
})
