import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

// Web build. Served by the Line server in production; `npm run dev` for local work.
// The dev proxy mirrors the server's `/suwayomi/*` proxy (docs/api.md), so the client runs
// against a local Suwayomi-Server without the .NET companion. Override the targets with
// SUWAYOMI_URL / LINE_URL when they live elsewhere.
const suwayomi = process.env.SUWAYOMI_URL || 'http://localhost:4567'
const lineUrl = process.env.LINE_URL || 'http://localhost:7337'

export default defineConfig({
  plugins: [preact()],
  base: './',
  define: { __TIZEN__: 'false' },
  server: {
    port: 5173,
    // Loopback by default (no firewall prompt); `npm run dev -- --host` to test from a tablet.
    host: '127.0.0.1',
    proxy: {
      '/suwayomi': { target: suwayomi, changeOrigin: true, rewrite: (p) => p.replace(/^\/suwayomi/, '') },
      '/api': { target: lineUrl, changeOrigin: true },
    },
  },
  build: { outDir: 'dist', target: 'es2020' },
})
