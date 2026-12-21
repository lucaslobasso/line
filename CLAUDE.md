# Line

Self-hosted manga + ebook reader. Manga sources come from Suwayomi-Server (runs the real Tachiyomi/Mihon/Keiyoushi
extension APKs); ebooks (PDF/EPUB/CBZ/CBR) are served by the Line companion. Part of the transit family (Terminal, Tube, Line, Route).

## Layout
- `client/` TypeScript + Preact 10 + Vite. One web UI for tablet (PWA), Windows (WebView2) and Tizen TV.
  `src/api/types.ts` = app-side model; `src/api/suwayomi.ts` = Suwayomi GraphQL adapter; `src/api/companion.ts` = Line API.
  `src/reader/` manga reader + shared paging maths (`paging.ts`) + `gestures.ts` (touch/zoom hook for paged stages).
  `src/books/` ebook readers, lazy chunks picked by `BookScreen` on `book.format`: `PdfReader` (pdf.js legacy, canvas per page),
  `EpubReader` (epub.js, CFI locator, `epub-prefs.ts`), `ComicReader` (CBZ/CBR on the paging maths); `progress.ts` = locators/resume/debounce.
  `src/offline/` `downloads.ts` (Cache Storage `line-offline`), `index-store.ts` (what is offline), `queue.ts` + `sync.ts`
  (progress queued while offline, replayed on start, on `online` and every 30 s), `register.ts` (service worker, http(s) only).
- `client/public/` `sw.js` (plain-JS service worker: page loads network first with the cached index offline, app files
  stale-while-revalidate, cache-first for downloaded pages/files with
  Range support), `manifest.webmanifest`, `icons/`, `favicon.*`, `mark.svg` (vendored from transit-ui, see below).
- `client/shells/tizen/` Tizen packaging (app id `LineTv0001.Line`: keep it). `build:tizen` assembles `dist-tizen/app/` (the `.wgt` content)
  and `dist-tizen/tv/` (the in-app update bundle); `npm run wgt` writes the unsigned `dist-tizen/Line.wgt` for Apps2Samsung;
  `package.mjs` needs Tizen Studio. The TV bundle has no PDF reader (pdf.js is not in it; BookScreen shows a message).
- Removals on History / Updates (`history.hidden`, `updates.hidden`) are synced across devices through `/api/state/{key}`:
  `ui/synced-core.ts` (merge/dirty/migration logic, tested) + `ui/synced-state.ts` (`useSyncedState`). localStorage is the cache and outbox.
- `server/` .NET 11 Native AOT companion, SQLite, port 7337. Contract: `docs/api.md`.
- `windows/` `Line.Windows` WebView2 CLIENT only (server URL in `line.json` next to the exe, default `http://localhost:7337`;
  retry page when unreachable; `isWindowsApp` = `chrome.webview` exists). No bundled server. `publish.ps1`, `install.ps1`
  (user install to `%LOCALAPPDATA%\Programs\Line`). `dotnet build windows/Line.Windows`.
- `docker/Dockerfile` builds client + server into one image. Deployed with Docker Compose
  next to a `suwayomi` service; nothing runs as a Windows service.

## Frameless window (Windows app)

The window has no native title bar (transit-ui 0.3.3, docs/integration.md section 11 there). `windows/Line.Windows/WindowChrome.cs` (the same file in Terminal, Tube and Line; keep them in step) removes the caption in `WM_NCCALCSIZE` (side and bottom frames stay: native resize, DWM shadow, Win11 corners), and a transparent layered child window above the WebView2 (`WS_EX_LAYERED | WS_EX_NOREDIRECTIONBITMAP`, clipped to the page's rects) answers `WM_NCHITTEST` with `HTCAPTION` / `HTMINBUTTON` / `HTMAXBUTTON` / `HTCLOSE` / `HTTOP*` and forwards the non-client mouse to the form, so `DefWindowProc` drags, Aero-snaps, maximizes on double-click and shows Snap Layouts. Why not WebView2's `app-region: drag`: it only drags (no caption buttons, so no Snap Layouts), and the WebView2 child HWND hides the page from the form's own hit testing. Do not call `DwmExtendFrameIntoClientArea` (measured: it stops the Snap Layouts flyout). `app.manifest` declares Windows 10/11; a layered child window needs it. The page side is transit `WindowControls` (mounted in `App` with `webviewBridge` from `platform.ts`, hidden while a reader is fullscreen); it reports its drag / button rects as `{type:'chrome'}` and posts `window:min|max|close`; the host answers `window-state:*`, `window-active:*`, `window-hover:*`, `window-press:*`. The retry page carries `WindowChrome.PageCaption` (drag bar + the same buttons). `--data-dir <folder>` runs a separate dev instance (own WebView2 profile, window.json, single-instance lock). A second launch sets the named event `<lock>.Show` (falls back to FindWindow), and `MainForm.EnsureOnScreen` moves the window to the cursor's screen when its top strip is on no screen (on show, on `DisplaySettingsChanged`, and in `RestorePlacement` via `OnScreen`).

## Constraints
- Tizen 5.0 = Chromium 63: build target es2017 for the Tizen bundle, no optional chaining/nullish in shipped code
  (Vite/esbuild transpiles), no `ResizeObserver`, no CSS `gap` on flex, no `aspect-ratio`. pdf.js must be the legacy build.
- D-pad navigation via `src/ui/focus.ts` (copied from Terminal). Every screen must be usable with arrows + Enter + Back.
- Touch first on the tablet: tap zones, swipe, pinch-zoom in the reader.
- The client only ever talks to the Line server origin (Suwayomi through `/suwayomi/*`).
- Tizen guard (`shells/tizen/assemble.mjs`) also scans epub.js: its `ResizeObserver` uses are feature-detected and allow-listed
  there. Service workers / Cache Storage need https or localhost; Tizen (file://) and the Windows app never register one.
- Offline cache keys are the exact request URLs (`bookFileUrl`, `bookPageUrl`, `manga.imageUrl`); keep readers using those helpers,
  and keep the URL patterns in `public/sw.js` in step (`src/offline/sw.test.ts` covers them).

## Commands
- client: `npm ci && npm test && npm run build` (`npm run build:tizen` for the TV bundle)
- server: `dotnet test server/Line.slnx`; AOT publish `dotnet publish server/Line.Server -c Release -r win-x64`
- Docker build hash: the image has no `.git`; pass `--build-arg LINE_COMMIT=$(git rev-parse --short HEAD)` (compose: `build.args.LINE_COMMIT`)
  or the About screen shows `dev` (`ARG`/`ENV` in the `web` stage of `docker/Dockerfile`, read by `client/build-info.ts`).
- Dev/E2E runs in Docker (`docker build -f docker/Dockerfile .`), Suwayomi as a container on 127.0.0.1:4567.
  Local listeners bind 127.0.0.1 only (the server defaults to loopback outside a container; `LINE_BIND` overrides).

## Design system (transit-ui)
- `client/src/ui/transit/` is a vendored copy of the shared transit-ui design system (tokens, Fira Code, base components,
  `Nav`, `focus-shell`, icons), as are the app icons in `client/public/` (favicon.*, mark.svg, icons/), `shells/tizen/icon.png`
  and `windows/Line.Windows/` (line.ico, tray*). Never edit them: change transit-ui, then `node ../transit-ui/sync.mjs line`;
  `npm run transit:verify` (also in CI) fails on drift.
- CSS order (`main.tsx`): transit fonts, tokens, accent, base, nav, then `ui/styles.css`, then `reader/reader.css`.
  Since transit-ui 0.4.0 surfaces are solid (no blur, sheen, glow or ambient gradients; see transit-ui `DESIGN.md`); never put `backdrop-filter` or blurred covers in app CSS.
  Reader bars are `.glass-bar`, page numbers `.glass-pill`; the reader's paper colours are the `--paper-*` tokens in reader.css.
  Use the tokens (`--s*`, `--fs-*`, `--r-*`, `--z-*`, `--dur-*`); 1rem = 16px at 1920 wide and on the TV (tokens.css owns the root size).
- Reading text (EPUB) uses `--font-reading`, never Fira Code; `.no-liga` on URLs, file names and paths.
- Shell: transit `<Nav>` in `Main` (`app.tsx`), screens in `.app-stage`; visited tabs stay mounted (hidden panes, display:none).
  Sheets and dialogs toggle `html.sheet-open` (`sheetOpened`), which transit's nav.css turns into the stage lift. `installKeysMode()` (app.tsx)
  keeps pointer presses from leaving focus rings (focus = d-pad). The brand mark is imported from `ui/transit/mark.svg?raw`. Tabs (`ui/tabs.ts`, transit 0.3.2 order): Search (the sources: search all, browse one, Extensions;
  `screens/Browse.tsx`, was "Browse"), Home (`screens/Home.tsx`: Continue reading from History + books in progress,
  Recent updates, Recently added books; rows picked in `ui/home-rows.ts`, no extra server calls), Manga (the library,
  `screens/Library.tsx`, was "Library"; top-right Updates (with the new-chapters badge, also on the tab) and History
  buttons push the `updates` / `history` routes), Books (only while books are on), then Settings (was "More") in the
  footer. Phone bar: Home, Manga, Search, Books, Settings (`barOrder`). `?tab=` takes the new ids and the old ones
  (library, browse, updates, history, more; `startTab`). Settings sections: Profile (the profile switch, first), Server,
  Reader, Manga (categories, extension repos), Categories, Offline (+ server downloads), Backup, About (+ TV app).
  Nav footer: Settings, then `status` = the start-up probe + browser online/offline next to the clock; no profile item.
- `public/sw.js` shell cache is per build: the `line-sw-version` Vite plugin stamps `__LINE_BUILD__` (`src/offline/sw-version.ts`),
  activate purges older `line-shell-*` caches. `build:tizen` moves the inlined Fira Code (woff2 only) out of app.css into `fonts/` via transit's `extract-fonts.mjs`.

## TV shell (transit-ui `tvshell`: self-update + remote log)
- The Tizen app is a loader (`shells/tizen/boot.js`, ES5) + a bundled UI. The Line server serves the current UI at `/tv/`
  (`dist-tizen/tv`, copied into the image by `docker/Dockerfile`); the TV checks `/tv/manifest.json` and updates itself.
  `boot.js`, `assemble-shell.mjs`, `wgt.mjs` and `src/ui/transit/src/shell/` are vendored (`use: ["tvshell"]` in transit-ui's config): never edit them.
- `src/app-config.json` (+ `app-config.ts`, imported first in `main.tsx`) holds id/name/`storagePrefix` `line.`/`tokenHeader: null`/`wgtName`.
  `dbName` and `stateKey` are not set, so they default to `line-ui` / `line.shell`: **never change them** once a TV has the app (`app-config.test.ts` pins them).
- `SHELL_MIN` (in `assemble.mjs`) stays 1 until the UI needs a newer loader (PIN gate: raise to 2 once TRANSIT_SECRET is on and every TV has the new .wgt). `markReady()` runs on App mount; `ui/update.tsx` wraps the shared update UI
  (`UpdateHost` in `Main`, `TvAppPanel` in Settings > About). `installRemoteLog()` is in `main.tsx`, `configureRemoteLog()` follows the saved server in `App`;
  the readers log page/chapter failures with `rlog`.
- Server: `RemoteLog.cs` (`POST /api/log`, stdout `tvlog ...`, no auth, rate limit per remote IP, no read-back), `/tv` is no-cache + CORS `*` and
  excluded from the SPA fallback. Debug on the TV: `docker logs line | grep tvlog`.
- Sync: `node ../transit-ui/sync.mjs line`; `npm run transit:verify` checks drift.
- Smart Hub Preview (transit-ui 0.6.0, section 14): `server/Line.Server/Preview.cs` (`MapTransitPreview` at `/tv/preview.json`, the
  Continue reading rule in `ContinueReading`, tested in `PreviewTests.cs`), posters by `PreviewImage.cs` (StbImageSharp/StbImageWriteSharp:
  ImageSharp 3.2+ needs a build-time license key, 3.1 has advisories). Suwayomi covers are WebP, which stb cannot read:
  `WebpConverter.cs` shells out to `dwebp` (`libwebp-tools` in the runtime image, `LINE_DWEBP` overrides the path) and the PNG goes through the same pipeline; no dwebp = placeholder. Client: `ui/deep-link.ts` (`listenDeepLinks` in `Main`, `nav.open`).
  Contract in `docs/api.md`. `.wgt` with `TRANSIT_PREVIEW_URL=http://<lan-ip>:7337/tv/preview.json` (+ device key).

## PIN gate (transit-ui 0.5.0, docs/integration.md section 12 there)
- Server: `server/Line.Server/Transit/TransitAuth.cs` is vendored (never edit; `docker/Dockerfile` copies it into the web stage for `transit:verify`). `Program.cs`: `RunCli`,
  `AddTransitAuth`, `UseTransitAuth` after CORS, `MapTransitAuth`. Off without `TRANSIT_SECRET`; users in `TRANSIT_USERS` (`/transit/users.json`, mount one volume
  shared by all transit apps, writable by uid `line`); `TRANSIT_DEVICE_KEY` for TV/Windows. `TransitAuth` gates one prefix, so `/api` uses the DI instance and
  `/suwayomi/*` (the proxy, outside `/api`) a second `TransitAuth` with `ProtectPrefix = "/suwayomi"` and the same settings (`suwayomiGate` in `Program.cs`).
  `/api/health` is open (Docker healthcheck). Settings also read from configuration (tests use `UseSetting`). Tests: `GateTests.cs`.
  Add a user: `printf '1234\n' | docker exec -i line /app/line-server --transit-set-pin alex`.
- Client: `App` wraps `AppBody` in transit `AuthGate` (only once a server is known); `api/gate.ts` = device header + credentials + 401 -> `notifyUnauthorized()` + `media()`
  (`?tt=` on every media URL, TV only; the web URL and offline cache keys never change) + `startMediaToken`. `ui/auth-ui.tsx` = Account/Users panels, shown in Settings > Profile.
  A Line profile (progress per person) is not a sign-in: the PIN decides who may open Line, the profile only splits book progress.
- Windows: `line.json` `deviceKey` -> `X-Transit-Device` on requests to the server origin only (`MainForm.cs`, WebResourceRequested, all contexts/source kinds).
  `install.ps1 -DeviceKey` (else `$env:TRANSIT_DEVICE_KEY`, else `-EnvFile <path>`; no hard-coded paths); existing line.json values are kept. TV: `TRANSIT_DEVICE_KEY=<key> npm run wgt`.
