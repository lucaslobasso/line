# Line

A self-hosted manga and book reader for the tablet, the PC and a Samsung TV. Line reads manga from your own [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server) (which runs the real Tachiyomi / Mihon / Keiyoushi extensions) in a Komikku-style interface, and reads PDF, EPUB, CBZ and CBR files from a books folder.

- **For people who run their own stack.** You already use Docker, and you want Tachiyomi-style reading without a phone.
- **Manga from the extensions you know.** Browse sources, keep a library with categories, read in paged right-to-left, left-to-right, double-page or webtoon mode, and follow updates.
- **Books too.** PDF (pdf.js), EPUB (epub.js) and comics in CBZ or CBR, with progress kept per profile.
- **Reads offline on the tablet.** Download chapters and books to the device; progress made offline is sent when the connection returns.
- **Brings your library.** Import a Komikku or Tachiyomi backup (`.tachibk`).

> **Status: early version (v0.1.0).** Unit tests cover the logic and a headless browser run covers the readers. The Tizen app builds and passes an automated Chromium 63 compatibility check but has not been run on a real TV. See [Status and limits](#status-and-limits).

**[How it works](#how-it-works) · [Quick start](#quick-start) · [Tablet (PWA and offline)](#tablet-pwa-and-offline) · [Windows client](#windows-client) · [Samsung TV](#samsung-tv) · [Komikku backup](#import-a-komikku-backup) · [Using it](#using-it) · [Development](#development) · [Layout](#project-layout) · [Status and limits](#status-and-limits)**

Screenshots and the API contract live in [`docs/`](docs/).

## How it works

```
 Tablet (PWA) ───┐
 Windows client ─┼──> Line server (port 7337) ──/suwayomi/*──> Suwayomi-Server ──> extensions
 Samsung TV ─────┘     serves the web app,
                       books, covers, progress, profiles (SQLite)
```

- **One origin.** Every client talks only to the Line server. It serves the web app, its own API (`/api/*`, see [`docs/api.md`](docs/api.md)) and a proxy to Suwayomi (`/suwayomi/*`).
- **Manga** go through Suwayomi's GraphQL API, called from the client (`client/src/api/suwayomi.ts`). Reading progress lives in Suwayomi.
- **Books** (PDF, EPUB, CBZ, CBR) are read from a folder by the Line server, with covers, page lists for comics, HTTP Range for PDF and EPUB, and progress per profile.
- **Server:** a small .NET 11 Native AOT minimal API with SQLite. **Client:** TypeScript and Preact, one codebase for the tablet, Windows and the TV.

## Quick start

Line runs in Docker next to Suwayomi. In the `personal-arr` stack it is the `line` profile (the `line` and `suwayomi` services). Standalone, build the image and run both containers:

```bash
docker build -f docker/Dockerfile -t line:latest .
docker run -d --name suwayomi -p 127.0.0.1:4567:4567 -v suwayomi:/home/suwayomi/.local/share/Tachidesk ghcr.io/suwayomi/tachidesk:stable
docker run -d --name line -p 7337:7337 \
  -e SUWAYOMI_URL=http://host.docker.internal:4567 \
  -v /path/to/books:/books -v line-data:/data line:latest
```

The image has no `.git`, so the build hash shown in Settings > About is `dev` unless you pass it: `--build-arg LINE_COMMIT=$(git rev-parse --short HEAD)`. In a compose file that is `build: { context: ..., dockerfile: docker/Dockerfile, args: { LINE_COMMIT: "${LINE_COMMIT:-}" } }` with `LINE_COMMIT` exported (or in `.env`) when you build.

Open `http://<your-host>:7337`. Settings (environment of the Line container):

| Variable | Default | Meaning |
| --- | --- | --- |
| `SUWAYOMI_URL` | `http://suwayomi:4567` | Suwayomi-Server address as the Line container reaches it. |
| `SUWAYOMI_USER`, `SUWAYOMI_PASS` | empty | Basic auth added by the proxy, if Suwayomi needs it. |
| `LINE_BOOKS_DIRS` | `/books` | Folders to scan for books (separated by `:` or `;`). |
| `LINE_DATA` | `/data` | SQLite data (profiles, book progress, covers). |
| `LINE_PORT` | `7337` | Listening port. |
| `LINE_BIND` | loopback; `0.0.0.0` in a container | Address to bind. |

Outside a container the server binds `127.0.0.1` only; set `LINE_BIND` to open it to the network. Add books by putting files in the books folder (then **Rescan**) or with the upload button on the Books tab. Do not commit `.env` files or the data folder.

## Tablet (PWA and offline)

Open Line in the tablet's browser and choose **Add to Home screen** (or Install). It then runs full screen with its own icon.

- **Offline reading.** On a chapter (long-press, or its menu) choose **Download for offline**, or use **Download next 5 / 10 / 25 unread** in the series menu. On the Books tab, long-press a book and choose **Download for offline** (a PDF or EPUB is stored whole, a CBZ or CBR page by page). **More > Offline** lists everything stored on the device, with sizes, and lets you open, cancel or remove items.
- **Without a connection** the app opens from its cache. If the server cannot be reached and something is downloaded, Line opens on More > Offline. Downloaded chapters and books open normally. Progress written offline is queued on the device and sent when the browser is online again.
- **Needs a secure origin.** Browsers only allow service workers and Cache Storage on `https://` or `http://localhost`. Over plain `http://192.168.x.x` the app works but cannot go offline; put Line behind an HTTPS reverse proxy (or the tablet's browser flag for insecure origins) to use it.
- **The device decides how much it keeps.** Line asks the browser for persistent storage; very large downloads may still be evicted on a tight tablet.

## PIN gate

Optional, shared with the other transit apps. Set `TRANSIT_SECRET` (and mount one volume at `/transit`, writable, shared by the apps) to make the web UI ask for a per-user PIN; both `/api` and the `/suwayomi` proxy are protected. Without the secret nothing changes. Add the first user with `printf '1234
' | docker exec -i line /app/line-server --transit-set-pin kai`, or in Settings > Profile while there is no user. The installed TV app and the Windows app skip the PIN with a device key (`TRANSIT_DEVICE_KEY`): build the TV package with `TRANSIT_DEVICE_KEY=<key> npm run wgt`, and give the Windows app `-DeviceKey` in `install.ps1` (or it reads `personal-arr\.env`). Profiles stay as they were: they only split book progress.

## Windows client

A small WebView2 window that shows the Line server. It never starts a server: Docker (or the NAS) runs it.

```powershell
pwsh windows/publish.ps1     # builds dist-windows\Line and a zip (needs the .NET 11 SDK)
pwsh windows/install.ps1     # installs to %LOCALAPPDATA%\Programs\Line with a Start menu shortcut
```

The server address is in `line.json` next to `Line.exe` (default `{ "server": "http://localhost:7337" }`). When the server does not answer, the window shows the reason and a **Retry** button. Window position is remembered. Needs the .NET 11 Desktop Runtime and WebView2 (both standard on Windows 11).

## Samsung TV

Line is not in the Samsung store. You sideload it once; after that it updates itself from your Line server.

**Install (first time)**

1. Put the TV in Developer Mode: open **Apps**, type `12345` on the remote, turn **Developer mode** on, enter the IP address of the PC that will run Apps2Samsung as the host PC, then restart the TV.
2. Build the package:

   ```bash
   cd client
   npm install
   npm run wgt      # builds the TV app and writes dist-tizen/Line.wgt (unsigned)
   ```

3. Open [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung), pick the TV, choose a custom `.wgt` and select `client/dist-tizen/Line.wgt`. Keep the default certificate and install.
4. Open Line on the TV and enter the address of your Line server (host and port, for example `192.168.1.10:7337`).

"Author certificate not match" means an older Line signed with another certificate is installed: uninstall it first, then install again.

The whole interface works with the remote (arrows, Enter, Back). The TV build has no PDF reader (pdf.js needs a newer engine than Tizen 5.0); EPUB and comics work.

**Updates**

The installed app is a small loader plus a copy of the interface. The server image also carries the current TV interface (served at `/tv/`). After you deploy a new server image, the TV shows **Update available** (Update now / Later) a few seconds after launch, or use **Settings > About > TV app > Check for updates**. Updating downloads the interface, checks it against the server's checksums, stores it on the TV and restarts the app; later launches start it from the TV without waiting for the network.

Reinstall with Apps2Samsung only when the app says **A new TV app is needed** (the loader or the app manifest changed).

**Troubleshooting**

- The TV sends its errors (and failed page and chapter loads from the readers) to the server log: `docker logs line | grep tvlog`. The endpoint has no login, like the rest of the API; it is capped in size and rate.
- If an update does not start (no first screen within 10 seconds, or an error before it), the app restarts on the previous version and says so; it does not offer that version again on its own (a manual check still does). **Settings > About > TV app > Use bundled version** drops downloaded updates.
- Signing with your own Tizen Studio certificate instead (`npm run package:tizen`), setup and debugging are described in [`client/shells/tizen/README.md`](client/shells/tizen/README.md).

This has not been tried on a real TV yet. Expect rough edges and please report them.

## Import a Komikku backup

Export a backup from Komikku or Tachiyomi / Mihon (a `.tachibk` file). In Line open **More > Backup > Import**, pick the file, and Line hands it to Suwayomi's restore. Your library, categories, chapters read and tracking come over. The matching extensions must be installed in Suwayomi: add the same extension repos under **More > Extension repos**, install the extensions, then import.

## Using it

**Keys (remote or keyboard)**

| Key | Action |
| --- | --- |
| Arrows | Move focus; in a reader, turn the page (follows the reading direction) |
| Enter | Select; in a reader, open the menu |
| Tools / red key / long-press Enter | Actions of the focused item |
| Back | Go back; closes the menu or sheet first |
| Previous / Next | Previous or next page |

**On touch:** tap the left or right third of a page to turn it, the middle to open the menu, swipe to turn, pinch to zoom, drag a zoomed page to pan. In the EPUB reader the menu has the table of contents and a **Text** sheet (size, theme, margins, line height). In the PDF reader the menu switches between **fit page** and **fit width**.

## Development

Client (Node.js, in `client/`):

```bash
npm install
npm run dev            # Vite on http://127.0.0.1:5173, proxying /suwayomi and /api (SUWAYOMI_URL, LINE_URL)
npm test               # unit tests (Vitest)
npm run build          # type check and web build into dist/
npm run build:tizen    # TV build into dist-tizen/app/, with the Chromium 63 compatibility guard
npm run package:tizen  # build, then sign into dist-tizen/Line.wgt (needs Tizen Studio)
npm run transit:verify # check the vendored transit-ui copy (design system, icons) is unchanged
```

Server (.NET 11 SDK, in `server/`): `dotnet test server/Line.slnx`. Windows client: `dotnet build windows/Line.Windows`.

[`CLAUDE.md`](CLAUDE.md) lists the conventions and the Tizen 5.0 constraints the code follows.

## Project layout

```
client/                 TypeScript + Preact + Vite
  src/api/              Suwayomi GraphQL adapter, Line server client
  src/reader/           manga reader and the shared paging maths, gestures
  src/books/            PDF (pdf.js), EPUB (epub.js) and comic (CBZ/CBR) readers
  src/offline/          downloads, offline index, queued progress, service worker registration
  src/ui/               app shell, focus navigation, screens
  public/               sw.js (service worker), manifest, icons
  shells/tizen/         Samsung TV packaging (own README)
server/                 Line.Server (.NET 11 Native AOT, SQLite) and its tests
windows/                Line.Windows: WebView2 client only, plus publish and install scripts
docker/                 Dockerfile (client + server in one image)
docs/                   API contract
```

## Status and limits

- **Early version, v0.1.0.** Unit tests cover the logic; a headless Chromium run covers the PDF, EPUB and comic readers against the Docker image.
- **Not run on a real TV.** The Tizen app builds and passes an automated Chromium 63 syntax check. It has no PDF reader.
- **Offline needs https or localhost**, and the cache is the browser's: it can be cleared by the browser. Manga browsing, search and the library need the server; only downloaded chapters and books are available offline.
- **EPUB** is paginated with a single column; fixed-layout EPUBs are shown as reflowable.
- **PDF** is rendered one page at a time to a canvas; very large pages are capped at 4096 px.
- **Docker image: amd64 verified.** The arm64 build is untested.
