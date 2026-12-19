import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the React app calls /api on the same origin; Vite forwards it to Django.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } },
  },
})
