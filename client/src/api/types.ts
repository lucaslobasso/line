// The app-side model. Screens only ever see these types; suwayomi-map.ts turns Suwayomi's
// GraphQL objects into them and companion.ts returns the Line API shapes (docs/api.md).

// ---- manga (Suwayomi) -----------------------------------------------------------------

export type ContentWarning = 'safe' | 'mixed' | 'nsfw'

export type SeriesStatus =
  | 'unknown' | 'ongoing' | 'completed' | 'licensed' | 'finished' | 'cancelled' | 'hiatus'

export interface Source {
  /** Suwayomi source id: a 64-bit number, so kept as a string. "0" is the local source. */
  id: string
  name: string
  /** "MangaDex (EN)". */
  displayName: string
  lang: string
  /** Suwayomi-relative icon path (resolve with MangaApi.imageUrl). */
  iconPath: string
  supportsLatest: boolean
  isConfigurable: boolean
  contentWarning: ContentWarning
  extensionPkg?: string
}

export interface Extension {
  pkgName: string
  name: string
  lang: string
  versionName: string
  iconPath: string
  isInstalled: boolean
  hasUpdate: boolean
  isObsolete: boolean
  contentWarning: ContentWarning
  /** Index URL of the store (repo) the extension comes from. */
  storeUrl?: string
}

export interface ExtensionStore {
  name: string
  indexUrl: string
  badge: string
}

export interface Category {
  id: number
  name: string
  order: number
  /** The built-in "Default" category (id 0): series without a category. */
  isDefault: boolean
}

export interface Series {
  id: number
  sourceId: string
  title: string
  /** Suwayomi-relative cover path, '' when the source has none. */
  coverPath: string
  inLibrary: boolean
  /** False until the details were fetched from the source once. */
  initialized: boolean
  author?: string
  artist?: string
  description?: string
  genres: string[]
  status: SeriesStatus
  unreadCount: number
  downloadCount: number
  bookmarkCount: number
  /** Ids of the categories the series is in (empty = Default). */
  categoryIds: number[]
  /** When it was added to the library (ms since epoch), 0 when not in it. */
  inLibraryAt: number
  /** Last time a chapter was read (ms), 0 if never; only filled by library queries. */
  lastReadAt: number
  /** Upload date of the newest chapter (ms), 0 if unknown. */
  latestUploadAt: number
  sourceName?: string
  url?: string
}

export interface Chapter {
  id: number
  seriesId: number
  name: string
  /** -1 when the source did not give a number. */
  number: number
  scanlator?: string
  /** ms since epoch, 0 when unknown. */
  uploadDate: number
  /** Reading order: higher is newer. */
  sourceOrder: number
  isRead: boolean
  isBookmarked: boolean
  isDownloaded: boolean
  /** 0-based index of the last page read. */
  lastPageRead: number
  /** 0 when not known yet (Suwayomi reports -1 until the pages were fetched). */
  pageCount: number
  /** ms since epoch, 0 if never read. */
  lastReadAt: number
  /** ms since epoch: when Line/Suwayomi first saw the chapter. */
  fetchedAt: number
}

/** One page image of a chapter. */
export interface Page {
  index: number
  /** Suwayomi-relative image path. */
  path: string
}

/** A chapter in Updates or History, together with its series. */
export interface ChapterWithSeries {
  chapter: Chapter
  series: Series
}
export type UpdateItem = ChapterWithSeries
export type HistoryItem = ChapterWithSeries

export interface SourcePage {
  series: Series[]
  hasNextPage: boolean
}

export type BrowseKind = 'popular' | 'latest' | 'search'

// Source filters (the search options of an extension). `position` is the index in the
// source's filter list, which is what Suwayomi wants back in FilterChangeInput.
export type TriState = 'ignore' | 'include' | 'exclude'

export type SourceFilter =
  | { kind: 'header'; name: string }
  | { kind: 'separator'; name: string }
  | { kind: 'checkbox'; name: string; default: boolean }
  | { kind: 'tristate'; name: string; default: TriState }
  | { kind: 'text'; name: string; default: string }
  | { kind: 'select'; name: string; default: number; values: string[] }
  | { kind: 'sort'; name: string; values: string[]; default: SortValue | null }
  | { kind: 'group'; name: string; filters: SourceFilter[] }

export interface SortValue {
  index: number
  ascending: boolean
}

/** Current value of one filter; groups hold one value per child. */
export type FilterValue = boolean | TriState | string | number | SortValue | null | FilterValue[]

export interface LibraryUpdateProgress {
  running: boolean
  finished: number
  total: number
}

export interface DownloadQueueItem {
  chapterId: number
  seriesId: number
  progress: number
  state: 'queued' | 'downloading' | 'finished' | 'error'
}

/** One chapter in Suwayomi's download queue, with what the queue screen shows. */
export interface DownloadItem {
  chapterId: number
  seriesId: number
  seriesTitle: string
  coverPath: string
  chapterName: string
  /** -1 when the source gave no number. */
  chapterNumber: number
  /** 0..1 */
  progress: number
  state: DownloadQueueItem['state']
  /** Failed attempts so far. */
  tries: number
}

export interface DownloadStatus {
  /** The downloader is running (false = paused). */
  running: boolean
  items: DownloadItem[]
}

/** Everything the manga screens need. Implemented by SuwayomiApi (suwayomi.ts). */
export interface MangaApi {
  /** A full URL for a Suwayomi-relative path (cover, page, icon). `width` downsizes on TV. */
  imageUrl(path: string, width?: number): string

  serverVersion(): Promise<string>

  // library
  categories(): Promise<Category[]>
  library(): Promise<Series[]>
  setInLibrary(seriesId: number, inLibrary: boolean): Promise<void>
  setCategories(seriesId: number, categoryIds: number[]): Promise<void>
  createCategory(name: string): Promise<Category>
  renameCategory(id: number, name: string): Promise<void>
  deleteCategory(id: number): Promise<void>
  /** `position` is 1-based among the user categories (Default is not counted). */
  moveCategory(id: number, position: number): Promise<void>
  updates(limit: number, offset?: number): Promise<UpdateItem[]>
  history(limit: number): Promise<HistoryItem[]>
  updateLibrary(): Promise<void>
  libraryUpdateProgress(): Promise<LibraryUpdateProgress>

  // series + chapters
  series(id: number): Promise<Series>
  /** Fetches details and/or chapters from the source (slow; network). */
  refreshSeries(id: number, details: boolean, chapters: boolean): Promise<{ series: Series; chapters: Chapter[] }>
  chapters(seriesId: number): Promise<Chapter[]>
  pages(chapterId: number): Promise<Page[]>
  updateChapters(ids: number[], patch: ChapterPatch): Promise<void>
  download(chapterIds: number[]): Promise<void>
  deleteDownloads(chapterIds: number[]): Promise<void>
  downloadQueue(): Promise<DownloadQueueItem[]>

  // sources + extensions
  sources(): Promise<Source[]>
  source(id: string): Promise<Source>
  /** The queue with titles and covers (Downloads screen). */
  downloadStatus(): Promise<DownloadStatus>
  /** Starts (true) or pauses (false) the server's downloader. */
  setDownloaderRunning(running: boolean): Promise<void>
  /** Takes chapters out of the queue (cancels them, or drops finished / failed ones). */
  dequeueDownloads(chapterIds: number[]): Promise<void>
  /** Empties the whole queue. */
  clearDownloadQueue(): Promise<void>
  /** Queues failed chapters again. */
  retryDownloads(chapterIds: number[]): Promise<void>
  sourceFilters(id: string): Promise<SourceFilter[]>
  browse(sourceId: string, kind: BrowseKind, page: number, query?: string,
    filters?: SourceFilter[], values?: FilterValue[]): Promise<SourcePage>
  extensions(refresh: boolean): Promise<Extension[]>
  installExtension(pkgName: string): Promise<void>
  updateExtension(pkgName: string): Promise<void>
  uninstallExtension(pkgName: string): Promise<void>
  extensionStores(): Promise<ExtensionStore[]>
  addExtensionStore(indexUrl: string): Promise<void>
  removeExtensionStore(indexUrl: string): Promise<void>
}

export interface ChapterPatch {
  isRead?: boolean
  isBookmarked?: boolean
  lastPageRead?: number
}

// ---- Line companion (docs/api.md) ------------------------------------------------------

export type BookFormat = 'pdf' | 'epub' | 'cbz' | 'cbr'

export interface BookProgress {
  /** pdf/cbz/cbr: 0-based page index as a string; epub: a CFI. */
  locator: string
  /** 0..1 */
  percent: number
  updatedAt: string
  finished: boolean
}

export interface Book {
  id: string
  title: string
  format: BookFormat
  folder: string
  sizeBytes: number
  addedAt: string
  pageCount: number | null
  hasCover: boolean
  progress: BookProgress | null
}

export interface BookPageInfo {
  index: number
  name: string
  width?: number
  height?: number
}

export interface Profile {
  id: string
  name: string
  color: string
}

export interface Health {
  ok: boolean
  version: string
  suwayomi: { reachable: boolean; version?: string }
}

export interface ServerConfig {
  suwayomiProxy: string
  booksEnabled: boolean
}

export type ImportState = 'pending' | 'running' | 'success' | 'failure'

/** Post-restore extension install (backups carry no extension APKs). */
export interface ImportExtensions {
  installed: string[]
  unmatched: string[]
  failed: string[]
  error?: string
}

export interface ImportStatus {
  state: ImportState
  progress?: number
  message?: string
  extensions?: ImportExtensions
}

export type BookSort = 'title' | 'added' | 'recent'
