import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    // The page calls /conversations on the Vite port and Vite forwards it to the backend, so the backend needs no CORS setup.
    proxy: { '/conversations': 'http://127.0.0.1:8000' },
  },
})
