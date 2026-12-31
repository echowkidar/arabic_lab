import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The start screen for the desktop app: the same component as on the website, packed into the exe.
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react()],
  build: {
    target: ['chrome108', 'es2020'],
    cssTarget: 'chrome108',
    outDir: '../electron/start',
    emptyOutDir: true,
    rollupOptions: { input: 'start.html' },
  },
})
