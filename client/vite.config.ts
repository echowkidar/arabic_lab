import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Only this app's own script files may run: code slipped into the page through an uploaded
// document or a text field is refused by the browser. Built app only, the dev server needs
// its inline scripts.
const ownScriptsOnly: Plugin = {
  name: 'own-scripts-only',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    attrs: { 'http-equiv': 'Content-Security-Policy', content: "script-src 'self'; object-src 'none'; base-uri 'self'" },
    injectTo: 'head-prepend',
  }],
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    ownScriptsOnly,
  ],
  build: {
    target: ['chrome108', 'es2020'],
    // The cabin app is Chrome 108. Tailwind's colours are written in a way it does not know
    // (oklch) and were missing there: this adds a plain version of each.
    cssTarget: 'chrome108',
    cssMinify: 'lightningcss',
  },
})

