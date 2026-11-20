# Shelf

Self-hosted manga + ebook reader. Manga sources come from Suwayomi-Server (runs the real Tachiyomi/Mihon/Keiyoushi
extension APKs); ebooks (PDF/EPUB/CBZ/CBR) are served by the Shelf companion. Sibling of `reel` (video) and `tunebox` (music).

## Layout
- `client/` TypeScript + Preact 10 + Vite. One web UI for tablet (PWA), Windows (WebView2) and Tizen TV.
  `src/api/types.ts` = app-side model; `src/api/suwayomi.ts` = Suwayomi GraphQL adapter; `src/api/companion.ts` = Shelf API.
- `client/shells/tizen/` Tizen packaging (copied from reel). `client/shells/pwa/` manifest + icons.
- `server/` .NET 11 Native AOT companion, SQLite, port 7337. Contract: `docs/api.md`.
- `windows/` WebView2 CLIENT only (points at a server URL in `shelf.json`). No bundled server.
- `docker/Dockerfile` builds client + server into one image. Deployed from the `personal-arr` repo (profile `shelf`)
  next to a `suwayomi` service; nothing runs as a Windows service.

## Constraints
- Tizen 5.0 = Chromium 63: build target es2017 for the Tizen bundle, no optional chaining/nullish in shipped code
  (Vite/esbuild transpiles), no `ResizeObserver`, no CSS `gap` on flex, no `aspect-ratio`. pdf.js must be the legacy build.
- D-pad navigation via `src/ui/focus.ts` (copied from reel). Every screen must be usable with arrows + Enter + Back.
- Touch first on the tablet: tap zones, swipe, pinch-zoom in the reader.
- The client only ever talks to the Shelf server origin (Suwayomi through `/suwayomi/*`).

## Commands
- client: `npm ci && npm test && npm run build` (`npm run build:tizen` for the TV bundle)
- server: `dotnet test server/Shelf.slnx`; AOT publish `dotnet publish server/Shelf.Server -c Release -r win-x64`
- Dev/E2E runs in Docker (`docker build -f docker/Dockerfile .`), Suwayomi as a container on 127.0.0.1:4567.
  Local listeners bind 127.0.0.1 only (the server defaults to loopback outside a container; `SHELF_BIND` overrides).
