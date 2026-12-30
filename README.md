# Line

<p align="center"><img src="client/public/icons/icon-192.png" width="96" alt=""></p>

<p align="center"><img src="docs/screenshots/desktop-library.webp" alt="Line: the manga library with covers" width="760"></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License MIT"></a>
  <img src="https://img.shields.io/badge/platform-browser%20%7C%20PWA%20%7C%20Samsung%20TV%20%7C%20Windows-lightgrey" alt="Platforms">
  <img src="https://img.shields.io/badge/server-.NET%2011%20Native%20AOT-512bd4" alt=".NET 11">
  <img src="https://img.shields.io/badge/run-Docker-2496ed" alt="Docker">
</p>

A self-hosted manga and book reader for the tablet, the PC and a Samsung TV. Line reads manga from your own [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server) in a Komikku-style interface, and reads PDF, EPUB, CBZ and CBR files from a books folder. You run one server in Docker; every screen talks to it.

> **Unofficial.** Line is not affiliated with Suwayomi, Tachiyomi / Mihon, Komikku, Keiyoushi or Samsung. Line ships no sources and no content. You bring your own extensions, and you are responsible for what you read with them.

**[What you get](#what-you-get) · [How it looks](#how-it-looks) · [Requirements](#requirements) · [Install](#install) · [Configuration](#configuration) · [Using it](#using-it) · [How it works](#how-it-works) · [Troubleshooting](#troubleshooting) · [Update](#update) · [Uninstall](#uninstall) · [Development](#development) · [Status and limits](#status-and-limits)**

## What you get

- **Manga from the extensions you know.** Browse sources, keep a library with categories, read in paged right-to-left, left-to-right, double-page or webtoon mode, and follow updates.
- **Books too.** PDF (pdf.js), EPUB (epub.js) and comics in CBZ or CBR, with progress kept per profile.
- **Night light** for reading in bed: a red tint and dimming, scheduled or on demand.
- **Offline on the tablet.** Download chapters and books to the device; progress made offline is sent when the connection returns.
- **Brings your library.** Import a Komikku or Tachiyomi / Mihon backup (`.tachibk`).
- **One interface everywhere.** Touch on the tablet, remote control on the TV, mouse and keyboard on the PC.
- **Optional PIN gate**, shared with the other apps of the [transit family](#the-transit-family).

The API contract is in [`docs/api.md`](docs/api.md).

## How it looks

Pictures of a real library (covers and pages belong to their publishers; Line ships no content).

The series page with its chapters, the reader, and the night light in the reader:

<p>
  <img src="docs/screenshots/desktop-series.webp" alt="Series page with chapters" width="49%">
  <img src="docs/screenshots/desktop-reader-night.webp" alt="Reader with the night light on" width="49%">
</p>

Extensions come from the repositories you add, the same ones Tachiyomi / Mihon users know. Settings > Night light tints the screen red and dims it, and the setting is shared by every device:

<p>
  <img src="docs/screenshots/desktop-extensions.webp" alt="Search > Extensions: installed extension, updates, available" width="100%">
</p>
<p>
  <img src="docs/screenshots/desktop-night-light.webp" alt="Settings > Night light" width="100%">
</p>

On a phone or tablet:

<p>
  <img src="docs/screenshots/phone-home.webp" alt="Phone: home with continue reading" width="24%">
  <img src="docs/screenshots/phone-reader.webp" alt="Phone: the reader" width="24%">
</p>

## Requirements

- Docker with Docker Compose, on a PC or NAS that stays on.
- A Suwayomi-Server (the compose example below starts one).
- For the Samsung TV app: a Samsung Tizen TV (5.0 or newer) in Developer Mode, [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) on a PC, and Node.js 22 to build the package.
- For the Windows app: Windows 10 or 11 with WebView2, the .NET 11 SDK to build it and the .NET 11 Desktop Runtime to run it.
- For offline reading on a tablet: an `https://` address (see [Tablet](#browser-phone-and-tablet-pwa)).

## Install

### 1. Server (Docker)

Line runs next to Suwayomi. Save this as `compose.yaml`:

```yaml
services:
  suwayomi:
    image: ghcr.io/suwayomi/suwayomi-server:stable
    restart: unless-stopped
    volumes:
      - suwayomi:/home/suwayomi/.local/share/Tachidesk
    # Not published: only Line needs to reach it. Add `ports: ["127.0.0.1:4567:4567"]`
    # if you also want Suwayomi's own web page on this machine.

  line:
    # Prebuilt image (built by this repo's CI from main as :latest, from tags as :<version>),
    image: ghcr.io/lucaslobasso/line:latest
    # or build it yourself instead:
    # build: { context: ., dockerfile: docker/Dockerfile, args: { LINE_COMMIT: "${LINE_COMMIT:-}" } }
    restart: unless-stopped
    depends_on: [suwayomi]
    ports:
      - "7337:7337"
    environment:
      SUWAYOMI_URL: http://suwayomi:4567
      # SUWAYOMI_USER: ...      # only if Suwayomi has basic auth on
      # SUWAYOMI_PASS: ...
      # TRANSIT_SECRET: ...     # turns the PIN gate on (see below)
    volumes:
      - /path/to/books:/books
      - line-data:/data
      # - transit:/transit      # with TRANSIT_SECRET, shared with the other apps

volumes:
  suwayomi:
  line-data:
  # transit:
```

```bash
docker compose up -d
```

Open `http://<your-host>:7337`.

Without Compose, plain Docker works too:

```bash
docker build -f docker/Dockerfile -t line:latest .
docker run -d --name suwayomi -p 127.0.0.1:4567:4567 -v suwayomi:/home/suwayomi/.local/share/Tachidesk ghcr.io/suwayomi/suwayomi-server:stable
docker run -d --name line -p 7337:7337 \
  -e SUWAYOMI_URL=http://host.docker.internal:4567 \
  -v /path/to/books:/books -v line-data:/data line:latest
```

Notes:

- The image has no `.git`, so the build hash shown in Settings > About is `dev` unless you pass it: `--build-arg LINE_COMMIT=$(git rev-parse --short HEAD)` (in Compose: the `args` line above, with `LINE_COMMIT` exported or in `.env`).
- The prebuilt image is built for amd64 (arm64 builds are untested). Building yourself works anywhere Docker runs.
- Add books by putting files in the books folder (then **Rescan**) or with the upload button on the Books tab. Without a books folder the Books tab stays hidden.
- Do not commit `.env` files or the data folder.

#### Install your extensions

Line ships no sources. In Line open **Settings > Manga > Extension repos**, add the repository of the extensions you use, then install them from the **Search** tab > **Extensions**. This is Suwayomi's extension system, so the repos and APKs are the same ones Tachiyomi / Mihon users know.

### 2. Samsung TV

Line is not in the Samsung store. You sideload it once; after that it updates itself from your Line server.

1. Put the TV in Developer Mode: open **Apps**, type `12345` on the remote, turn **Developer mode** on, enter the IP address of the PC that will run Apps2Samsung as the host PC, then restart the TV.
2. Build the package:

   ```bash
   cd client
   npm ci
   npm run wgt      # builds the TV app and writes dist-tizen/Line.wgt (unsigned)
   ```

   If the PIN gate is on, build with the device key so the TV skips the PIN: `TRANSIT_DEVICE_KEY=<key> npm run wgt` (the same key as the server's `TRANSIT_DEVICE_KEY`).
3. Open [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung), pick the TV, choose a custom `.wgt` and select `client/dist-tizen/Line.wgt`. Keep the default certificate and install.
4. Open Line on the TV and enter the address of your Line server (host and port, for example `192.168.1.20:7337`).

"Author certificate not match" means an older Line signed with another certificate is installed: uninstall it first, then install again.

The whole interface works with the remote (arrows, Enter, Back). The TV build has no PDF reader (pdf.js needs a newer engine than Tizen 5.0); EPUB and comics work. To sign with your own Tizen Studio certificate instead (`npm run package:tizen`), see [`client/shells/tizen/README.md`](client/shells/tizen/README.md).

#### Smart Hub Preview (tiles on the TV home bar)

With the Line app focused on the TV's home bar, Smart Hub can show **Continue reading** tiles (like "continue watching"): the chapter you stopped in, the next chapter of a series you are reading, or a new chapter of a series you had caught up on ("New chapter"), plus **Books in progress**. A tile opens that chapter or book directly; Back goes to the series (or book) page and then Home. Series you removed or cleared from History are left out.

Build the `.wgt` with the address the TV can reach (your PC or NAS on the LAN, not `localhost`):

```bash
TRANSIT_DEVICE_KEY=<key> TRANSIT_PREVIEW_URL=http://<pc-ip>:7337/tv/preview.json npm run wgt
```

and reinstall it once (this loader is shell 3). The TV fetches the tiles about every 10 minutes; with the PIN gate on, the device key goes in the URL as `?k=` (LAN only). Without `TRANSIT_PREVIEW_URL` nothing changes. Samsung documents the feature for 2016-2021 TVs; whether a sideloaded app gets the tiles depends on the TV.

### 3. Windows app

A small WebView2 window that shows the Line server. It never starts a server: Docker (or the NAS) runs it.

```powershell
pwsh windows/publish.ps1     # builds dist-windows\Line and a zip (needs the .NET 11 SDK)
pwsh windows/install.ps1     # installs to %LOCALAPPDATA%\Programs\Line with a Start menu shortcut
```

The server address is in `line.json` next to `Line.exe` (default `{ "server": "http://localhost:7337" }`). When the server does not answer, the window shows the reason and a **Retry** button. Window position is remembered. With the PIN gate on, run `install.ps1 -DeviceKey <key>` (the server's `TRANSIT_DEVICE_KEY`) so the app skips the PIN. Without `-DeviceKey` the script uses the `TRANSIT_DEVICE_KEY` environment variable, or reads it from a `.env` file you name: `install.ps1 -EnvFile C:\path	o\.env`. The key is never printed.

### 4. Browser, phone and tablet (PWA)

Open `http://<your-host>:7337` in any modern browser. On a tablet or phone choose **Add to Home screen** (or Install); it then runs full screen with its own icon.

- **Offline reading.** On a chapter (long-press, or its menu) choose **Download for offline**, or use **Download next 5 / 10 / 25 unread** in the series menu. On the Books tab, long-press a book and choose **Download for offline** (a PDF or EPUB is stored whole, a CBZ or CBR page by page). **Settings > Offline** lists everything stored on the device, with sizes, and lets you open, cancel or remove items.
- **Without a connection** the app opens from its cache. If the server cannot be reached and something is downloaded, Line opens on Settings > Offline. Downloaded chapters and books open normally. Progress written offline is queued on the device and sent when the browser is online again.
- **Needs a secure origin.** Browsers only allow service workers and Cache Storage on `https://` or `http://localhost`. Over plain `http://192.168.x.x` the app works but cannot go offline; put Line behind an HTTPS reverse proxy (or use the browser's flag for insecure origins) to use it.
- **The device decides how much it keeps.** Line asks the browser for persistent storage; very large downloads may still be evicted on a tight tablet.

### PIN gate (optional)

Set `TRANSIT_SECRET` (and mount one writable volume at `/transit`, shared by the apps of the transit family) to make the web UI ask for a per-user PIN. Both `/api` and the `/suwayomi` proxy are protected; `/api/health` stays open for the Docker healthcheck. Without the secret nothing changes.

Add the first user from Settings > Profile (possible while there is no user), or from the command line:

```bash
printf '1234\n' | docker exec -i line /app/line-server --transit-set-pin alex
```

Five wrong PINs lock that name and address for a minute. Sign-ins are also limited for the whole server (10 at once, then one per second; more get HTTP 429), so a flood of them cannot slow Line down for people who are already signed in.

The same program also takes `--transit-delete-user <name>` and `--transit-list-users`. The installed TV app and the Windows app skip the PIN with a device key (`TRANSIT_DEVICE_KEY`, see above). Line profiles stay as they were: they only split book progress.

## Configuration

Environment of the Line container.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SUWAYOMI_URL` | `http://suwayomi:4567` in the image (`http://localhost:4567` outside it) | Suwayomi-Server address as the Line container reaches it. |
| `SUWAYOMI_USER`, `SUWAYOMI_PASS` | empty | Basic auth added by the proxy, if Suwayomi needs it. |
| `LINE_BOOKS_DIRS` | `/books` | Folders to scan for books, separated by `;`. |
| `LINE_DATA` | `/data` | SQLite data (profiles, book progress, covers). |
| `LINE_PORT` | `7337` | Listening port. |
| `LINE_BIND` | `127.0.0.1`; `0.0.0.0` in a container | Address to bind. Outside a container the server listens on loopback only. |
| `LINE_WEB_ROOT` | `/app/wwwroot` in the image | Folder with the built web app. |
| `ASPNETCORE_URLS` | unset | If set, replaces `LINE_BIND` and `LINE_PORT` for the listener. |
| `TRANSIT_SECRET` | unset | Key for the PIN session cookie. Unset: the PIN gate is off. |
| `TRANSIT_USERS` | `/transit/users.json` | Users file of the PIN gate. |
| `TRANSIT_DEVICE_KEY` | unset | Key the TV and Windows apps send to skip the PIN. |

Build-time: `LINE_COMMIT` (Docker build argument) sets the hash shown in Settings > About.

## Using it

**Import a Komikku backup.** Export a backup from Komikku or Tachiyomi / Mihon (a `.tachibk` file). In Line open **Settings > Backup > Import**, pick the file, and Line hands it to Suwayomi's restore. Your library, categories, chapters read and tracking come over. The matching extensions must be installed in Suwayomi: add the same extension repos under **Settings > Manga > Extension repos**, install the extensions, then import.

**Night light.** **Settings > Night light** has Off, Always on and Scheduled, with sliders for the red strength and the dimming, and a live preview. The setting is shared by every device. In a reader, the moon button (or the `N` key, or the yellow key on the TV remote) flips it for the current session unless the mode is Always on.

**Keys (remote or keyboard)**

| Key | Action |
| --- | --- |
| Arrows | Move focus; in a reader, turn the page (follows the reading direction) |
| Enter | Select; in a reader, open the menu |
| Tools / red key / long-press Enter | Actions of the focused item |
| Back | Go back; closes the menu or sheet first |
| Previous / Next | Previous or next page |

**On touch:** tap the left or right third of a page to turn it, the middle to open the menu, swipe to turn, pinch to zoom, drag a zoomed page to pan. In the EPUB reader the menu has the table of contents and a **Text** sheet (size, theme, margins, line height). In the PDF reader the menu switches between **fit page** and **fit width**.

## How it works

```
 Browser / tablet (PWA) ─┐
 Windows app ────────────┼──> Line server (port 7337) ──/suwayomi/*──> Suwayomi-Server ──> extensions
 Samsung TV app ─────────┘     serves the web app, books,
                               covers, progress, profiles (SQLite)
```

- **One origin.** Every client talks only to the Line server. It serves the web app, its own API (`/api/*`, see [`docs/api.md`](docs/api.md)) and a proxy to Suwayomi (`/suwayomi/*`).
- **Manga** go through Suwayomi's GraphQL API, called from the client (`client/src/api/suwayomi.ts`). Reading progress lives in Suwayomi.
- **Books** (PDF, EPUB, CBZ, CBR) are read from a folder by the Line server, with covers, page lists for comics, HTTP Range for PDF and EPUB, and progress per profile.
- **TV updates.** The server image also carries the current TV interface (served at `/tv/`). The installed TV app is a small loader plus a copy of the interface and updates itself from it.
- **Server:** a small .NET 11 Native AOT minimal API with SQLite. **Client:** TypeScript and Preact, one codebase for the tablet, Windows and the TV.

## Troubleshooting

- **Line cannot reach Suwayomi.** Check `SUWAYOMI_URL` from the Line container's point of view (`http://suwayomi:4567` when both are in one Compose file). `GET /api/config` on the Line server reports whether Suwayomi is reachable.
- **Books tab is missing.** The books folder (`LINE_BOOKS_DIRS`) does not exist in the container. Mount one at `/books`.
- **Offline reading does nothing.** The page is on plain `http://` over the network. Use `https://` or `http://localhost` (see [Browser, phone and tablet](#4-browser-phone-and-tablet-pwa)).
- **Import fails or books of the backup are empty.** Install the matching extensions in Suwayomi first, then import again.
- **TV: "Author certificate not match".** Uninstall the older Line from the TV, then install the new `.wgt`.
- **TV: errors and failed page or chapter loads** are sent to the server log: `docker logs line | grep tvlog`. The endpoint has no login, like the rest of the API; it is capped in size and rate.
- **TV: an update does not start.** If there is no first screen within 10 seconds, or an error before it, the app restarts on the previous version and says so; it does not offer that version again on its own (a manual check still does). **Settings > About > TV app > Use bundled version** drops downloaded updates. The app says **A new TV app is needed** when the loader changed: reinstall the `.wgt` then.
- **Windows: the window shows an error and Retry.** The server in `line.json` is not answering. Fix the address or start the container.

## Update

- **Server:** `docker compose pull && docker compose up -d` (or rebuild the image if you build it yourself). Data in the volumes is kept.
- **TV:** after you deploy a new server image, the TV shows **Update available** (Update now / Later) a few seconds after launch, or use **Settings > About > TV app > Check for updates**. Updating downloads the interface, checks it against the server's checksums, stores it on the TV and restarts the app.
- **Windows:** pull, then run `windows/publish.ps1` and `windows/install.ps1` again. An existing `line.json` is kept.
- **PWA:** reloads itself from the server when online.

## Uninstall

- **Server:** `docker compose down -v` (removes the containers and the `line-data` and `suwayomi` volumes; your books folder is not touched).
- **TV:** remove the app from the Apps screen.
- **Windows:** `pwsh windows/install.ps1 -Uninstall`. Window position and the WebView2 cache in `%LOCALAPPDATA%\Line` are kept; delete that folder to remove them too.
- **PWA:** remove it from the home screen. Offline data is under Settings > Offline.

## Development

Client (Node.js 22, in `client/`):

```bash
npm ci
npm run dev            # Vite on http://127.0.0.1:5173, proxying /suwayomi and /api (SUWAYOMI_URL, LINE_URL)
npm test               # unit tests (Vitest)
npm run build          # type check and web build into dist/
npm run build:tizen    # TV build into dist-tizen/app/, with the Chromium 63 compatibility guard
npm run package:tizen  # build, then sign into dist-tizen/Line.wgt (needs Tizen Studio)
npm run transit:verify # check the vendored transit-ui copy (design system, icons) is unchanged
```

Server (.NET 11 SDK): `dotnet test server/Line.slnx`. Windows client: `dotnet build windows/Line.Windows`.

[`CLAUDE.md`](CLAUDE.md) lists the conventions and the Tizen 5.0 constraints the code follows. Files under `client/src/ui/transit/`, the app icons and the PIN gate (`server/Line.Server/Transit/`) are vendored from [transit-ui](https://github.com/lucaslobasso/transit-ui): do not edit them here.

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

- **Early version (v0.2.0).** Unit tests cover the logic; a headless Chromium run covers the PDF, EPUB and comic readers against the Docker image.
- **TV app limits.** The TV runs Chromium 63, so the TV app has no PDF reader (pdf.js needs a newer engine). PDFs open on the tablet, PC and browser.
- **Offline needs https or localhost**, and the cache is the browser's: it can be cleared by the browser. Manga browsing, search and the library need the server; only downloaded chapters and books are available offline.
- **EPUB** is paginated with a single column; fixed-layout EPUBs are shown as reflowable.
- **PDF** is rendered one page at a time to a canvas; very large pages are capped at 4096 px.
- **Docker image:** amd64 verified, arm64 untested.

## The transit family

Four self-hosted apps that share one look ([transit-ui](https://github.com/lucaslobasso/transit-ui)), one PIN gate and the same
clients: a Samsung TV (Tizen) app, a Windows app and the browser.

| App | What it plays | Port |
| --- | --- | --- |
| [Terminal](https://github.com/lucaslobasso/terminal) | Series, anime and movies from Jellyfin | 7335 |
| [Tube](https://github.com/lucaslobasso/tube) | YouTube Music | 7336 |
| [Line](https://github.com/lucaslobasso/line) | Manga (Suwayomi sources) and PDF/EPUB/CBZ books | 7337 |
| [Route](https://github.com/lucaslobasso/route) | Your own folders: raw files and a player | 7338 |

## License

MIT, see [LICENSE](LICENSE). Bundles Fira Code (SIL Open Font License 1.1, see `client/src/ui/transit/fonts/OFL.txt`).
