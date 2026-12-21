# Line API contract (companion server, port 7337)

The client talks ONLY to the Line server (one origin). The server serves the built web client at `/`,
its own API at `/api/*`, and proxies Suwayomi at `/suwayomi/*`.

All JSON is camelCase. Errors: `{ "error": "message" }` with a 4xx/5xx status.
Profiles: the client sends `X-Line-Profile: <profileId>` on book progress calls (default profile `"default"`).

## Health / config
- `GET /api/health` → `{ ok: true, version, suwayomi: { reachable: bool, version?: string } }`
- `GET /api/config` → `{ suwayomiProxy: "/suwayomi", booksEnabled: bool }`

## Profiles
- `GET /api/profiles` → `Profile[]` where `Profile = { id, name, color }`
- `POST /api/profiles` body `{ name, color }` → `Profile`
- `DELETE /api/profiles/{id}`

## Synced state
Small JSON values shared by every device (global, not per profile). Used for what Remove / Clear hid on History and Updates, and the night light setting.
- `GET /api/state/{key}` → the stored JSON (`application/json`), or `404` when never set
- `PUT /api/state/{key}` body = any JSON value (256 KB max) → `204`
- Keys: `history.hidden`, `updates.hidden`, `nightlight` (`{mode,from,to,warmth,dim}`); any other key → `400`; a body that is not valid JSON → `400`.

## Books (PDF / EPUB / CBZ / CBR from LINE_BOOKS_DIRS, default `/books`)
`Book = { id, title, format: "pdf"|"epub"|"cbz"|"cbr", folder, sizeBytes, addedAt, pageCount: number|null, hasCover: bool,
          progress: BookProgress|null }`
`BookProgress = { locator: string, percent: number /*0..1*/, updatedAt, finished: bool }`
  - locator meaning per format: pdf/cbz/cbr = page index as string ("0"-based); epub = CFI string.
- `GET /api/books?q=&folder=&sort=title|added|recent` → `Book[]` (progress for the profile in the header)
- `GET /api/books/folders` → `string[]` (relative folder paths, for shelves)
- `GET /api/books/{id}` → `Book`
- `GET /api/books/{id}/file` → raw file, supports HTTP Range (pdf.js range requests, epub.js)
- `GET /api/books/{id}/pages` (cbz/cbr only) → `{ count, pages: [{ index, name, width?: number, height?: number }] }`
- `GET /api/books/{id}/pages/{n}?maxWidth=` → image bytes (natural sort of archive entries; optional downscale may be a no-op v1)
- `GET /api/books/{id}/cover` → image (404 if none). CBZ/CBR: first image. EPUB: OPF cover. PDF: whatever the client uploaded.
- `PUT /api/books/{id}/cover` body = image bytes (client-rendered PDF page 1, JPEG/PNG/WebP) → 204
- `PUT /api/books/{id}/progress` body `{ locator, percent, finished }` → `BookProgress`
- `POST /api/books/upload?folder=` multipart `file` → `Book` (saves into the first books dir / folder)
- `POST /api/books/rescan` → `{ count }`

## Suwayomi proxy
- `ANY /suwayomi/{**path}` → `${SUWAYOMI_URL}/{path}` (GraphQL at `/suwayomi/api/graphql`, images at
  `/suwayomi/api/v1/...`). Forwards method, body, query, Range, content-type; streams response.
  Optional `SUWAYOMI_USER`/`SUWAYOMI_PASS` → basic auth added server-side.
- `GET /api/img?u=<suwayomi-relative-path>&w=<maxWidth>` → page/thumbnail image, optionally downscaled for TV
  (v1 may just pass through).

## Komikku / Tachiyomi backup import
- `POST /api/import/tachibk` multipart `file` (.tachibk / .proto.gz) → `{ jobId }` — forwards to Suwayomi's
  `restoreBackup` GraphQL mutation (multipart upload per GraphQL multipart spec).
- `GET /api/import/{jobId}` → `{ state: "pending"|"running"|"success"|"failure", progress?: number, message?: string, extensions?: ImportExtensions }`
  (reads Suwayomi `restoreStatus`). `ImportExtensions = { installed: string[] /*extension names*/, unmatched: string[] /*source ids no repo provides*/,
  failed: string[] /*"Name: error"*/, error?: string /*whole step failed*/ }`.
  - Backups carry no extension APKs, so once the restore reaches SUCCESS the server runs `fetchExtensions`, takes the distinct `sourceId`s of
    library manga whose `source` is null, maps them to catalog extensions through `extension.source.nodes[].id`, and installs each one that is not
    installed (`updateExtension install:true`). Runs once per job id (later polls reuse the result); while it runs the status is `running` with
    message "installing extensions". Errors never fail the restore: they are logged and reported in `extensions.failed` / `extensions.error`.
    `extensions` is only present on `success`.

## Samsung Smart Hub Preview (`server/Line.Server/Preview.cs`, transit-ui integration.md section 14)
- `GET /tv/preview.json` → Samsung's preview JSON (`TransitPreview`, `no-store`, expires in 12 h). Gated like `/api` although `/tv`
  is open; the TV sends the device key as `?k=`. Never an error: Suwayomi down or slow (8 s) = no manga section.
  - **Continue reading** (at most 20, newest read first): from Suwayomi History (chapters with `lastReadAt`, one per series, minus
    what `history.hidden` hides). Per series: its newest entry unfinished (`!isRead`, `lastPageRead > 0`) → that chapter; else the
    first unread chapter right after the furthest read one (one `chapters(condition:{mangaId})` query per series, 4 at a time),
    subtitle `New chapter · Ch. N` when it was fetched after the series was last read. Nothing to continue = no tile.
    Tile: title = manga title, subtitle `Ch. N · <name>` (name left out when it only repeats the number), ratio `2by3`,
    `action_data` `{"a":"read","id":"<chapterId>","series":"<mangaId>"}`, not playable.
  - **Books in progress** (only while books are on, at most 10): the `default` profile's started, unfinished books
    (the TV fetcher sends no profile), subtitle `N% read`, `action_data` `{"a":"book","id":"<bookId>"}`.
- `GET /tv/preview/img/m/{mangaId}.jpg`, `GET /tv/preview/img/b/{bookId}.jpg` → 240x360 JPEG ≤ 360 KB (Samsung's `2by3` limits):
  the Suwayomi thumbnail / book cover centre-cropped to 2:3 and scaled (`PreviewImage.cs`, StbImageSharp + StbImageWriteSharp,
  pure managed, AOT-safe). WebP covers (what Suwayomi serves) are first converted to PNG with `dwebp` (`libwebp-tools` in the image,
  `WebpConverter.cs`, 10 s limit, binary overridable with `LINE_DWEBP`); undecodable covers, or no dwebp, get a plain placeholder poster. Cached in memory 6 h; `max-age=3600`.

## Manga (via Suwayomi GraphQL, client-side adapter `client/src/api/suwayomi.ts`)
No Line endpoints: the client calls `/suwayomi/api/graphql` directly through the proxy.

## Server implementation notes (as built)
- Profile `default` always exists and cannot be deleted (400). Progress writes for any other profile id are accepted as-is.
- `GET /api/books?folder=` matches the folder and its subfolders; `sort=recent` lists only books with progress for the profile; `q` matches title or folder.
- `/pages` entries omit `width`/`height` (not computed). `/pages/{n}` ignores `maxWidth`; `/api/img` ignores `w` (no AOT-safe resizer bundled).
- CBR pages use SharpCompress. RAR or ZIP is picked by the file signature, not the extension (many .cbr are ZIPs).
  An unreadable archive answers 422 `{ error }` (same for a corrupt CBZ) and is retried on every rescan.
- `POST /api/books/upload`: 400 for a bad folder/name/extension (only pdf, epub, cbz, cbr), 409 when the file already exists; the folder is created.
- `PUT /api/books/{id}/cover`: body must be JPEG/PNG/WebP/GIF/AVIF/BMP by magic bytes (400 otherwise), 10 MB max.
- `/suwayomi/*` answers 502 `{ error }` when Suwayomi is unreachable; WebSocket (GraphQL subscriptions) is not proxied.
- `GET /api/import/{jobId}` returns `failure` with message "unknown import job" when Suwayomi has no such restore; `pending` = Suwayomi IDLE.
- `LINE_BOOKS_DIRS` defaults to `/books` in a container and `./books` otherwise; `LINE_DATA` to `/data` / `./data`.
- The server binds `127.0.0.1` by default and `0.0.0.0` only in a container; override with `LINE_BIND` or `ASPNETCORE_URLS`.

## Client-side assumptions (offline / PWA)
- The service worker (`client/public/sw.js`) serves from Cache Storage `line-offline`, ignoring the query string, for `GET` of
  `/api/books/{id}/file` (with `Range` answered as `206` from the stored whole file), `/api/books/{id}/pages/{n}`,
  `/api/books/{id}/cover` and `/suwayomi/api/v1/manga/{m}/chapter/{c}/page/{n}`. Everything else goes to the network.
- Downloads fetch those same URLs without a query (`maxWidth` is a no-op on the server), so the file endpoint must keep answering
  a plain `GET` with `200` and `Content-Length`.
- Progress writes (`PUT /api/books/{id}/progress`, Suwayomi `updateChapters`) that fail with a network error are queued on the
  device and replayed in order; a `4xx` on replay drops that write. The client treats `502/503/504` from the proxy as a network error.
- `PUT /api/books/{id}/cover` is called once by the PDF reader (page 1 as JPEG, about 360 px wide) when `hasCover` is false.
- `POST /api/books/upload` is used by the Books tab (one request per file).
