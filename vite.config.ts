import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Local-only dev server. Keeps a stable port so the mock test URL is predictable.
export default defineConfig({
  plugins: [react()],
  // Relative base keeps the built bundle openable from the filesystem.
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // Relative asset URLs, so the built test can also be opened straight from
    // the filesystem (file://) without a server.
    assetsDir: 'assets',
  },
})
