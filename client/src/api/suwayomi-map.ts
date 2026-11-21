// Pure translation between Suwayomi-Server GraphQL objects (v2.x schema) and the app model.
// No fetches here, so everything is unit-tested against fixture JSON captured from a real
// server (fixtures/*.json).
//
// Units, as Suwayomi sends them: ids of sources and all timestamps are LongString (strings);
// uploadDate is in milliseconds, lastReadAt / fetchedAt / inLibraryAt are in seconds.

import type {
  DownloadStatus,
  Category, Chapter, ChapterWithSeries, ContentWarning, Extension, ExtensionStore, FilterValue, Page,
  SeriesStatus, Series, SortValue, Source, SourceFilter, TriState,
} from './types'

// ---- raw shapes (only the fields the queries in suwayomi.ts ask for) ------------------

export interface RawSource {
  id: string
  name: string
  displayName: string
  lang: string
  iconUrl: string
  supportsLatest: boolean
  isConfigurable: boolean
  contentWarning?: string
  extension?: { pkgName: string } | null
}

export interface RawExtension {
  pkgName: string
  name: string
  lang: string
  versionName: string
  iconUrl: string
  isInstalled: boolean
  hasUpdate: boolean
  isObsolete: boolean
  contentWarning?: string
  storeIndexUrl?: string | null
}

export interface RawStore {
  name: string
  indexUrl: string
  badgeLabel?: string
}

export interface RawCategory {
  id: number
  name: string
  order: number
  default?: boolean
  isDefaultCategory?: boolean
}

export interface RawManga {
  id: number
  sourceId: string
  title: string
  thumbnailUrl?: string | null
  inLibrary?: boolean
  initialized?: boolean
  author?: string | null
  artist?: string | null
  description?: string | null
  genre?: string[] | null
  status?: string | null
  unreadCount?: number
  downloadCount?: number
  bookmarkCount?: number
  inLibraryAt?: string | null
  realUrl?: string | null
  categories?: { nodes: { id: number }[] } | null
  lastReadChapter?: { lastReadAt?: string | null } | null
  latestUploadedChapter?: { uploadDate?: string | null } | null
  source?: { displayName?: string } | null
}

export interface RawChapter {
  id: number
  mangaId: number
  name: string
  chapterNumber?: number | null
  scanlator?: string | null
  uploadDate?: string | null
  sourceOrder?: number
  isRead?: boolean
  isBookmarked?: boolean
  isDownloaded?: boolean
  lastPageRead?: number
  pageCount?: number
  lastReadAt?: string | null
  fetchedAt?: string | null
  manga?: RawManga | null
}

/** A filter as fetched with the aliases in suwayomi.ts (FILTER_FIELDS). */
export interface RawFilter {
  __typename: string
  name: string
  checkBoxDefault?: boolean
  triStateDefault?: string
  textDefault?: string
  selectDefault?: number
  values?: string[]
  sortDefault?: { index: number; ascending: boolean } | null
  filters?: RawFilter[]
}

/** Suwayomi's FilterChangeInput. */
export interface FilterChange {
  position: number
  checkBoxState?: boolean
  triState?: 'IGNORE' | 'INCLUDE' | 'EXCLUDE'
  textState?: string
  selectState?: number
  sortState?: { index: number; ascending: boolean }
  groupChange?: FilterChange
}

// ---- small helpers --------------------------------------------------------------------

/** LongString → number; garbage and null become 0. */
export function longToNumber(v: string | number | null | undefined): number {
  if (v == null) return 0
  const n = typeof v === 'number' ? v : parseInt(v, 10)
  return isFinite(n) ? n : 0
}

export function secondsToMs(v: string | null | undefined): number {
  return longToNumber(v) * 1000
}

function warning(v: string | undefined): ContentWarning {
  if (v === 'NSFW') return 'nsfw'
  if (v === 'MIXED') return 'mixed'
  return 'safe'
}

const STATUS: { [k: string]: SeriesStatus } = {
  ONGOING: 'ongoing',
  COMPLETED: 'completed',
  LICENSED: 'licensed',
  PUBLISHING_FINISHED: 'finished',
  CANCELLED: 'cancelled',
  ON_HIATUS: 'hiatus',
}

function opt(s: string | null | undefined): string | undefined {
  return s ? s : undefined
}

// ---- mapping --------------------------------------------------------------------------

export function mapSource(r: RawSource): Source {
  return {
    id: String(r.id),
    name: r.name,
    displayName: r.displayName || r.name,
    lang: r.lang,
    iconPath: r.iconUrl || '',
    supportsLatest: !!r.supportsLatest,
    isConfigurable: !!r.isConfigurable,
    contentWarning: warning(r.contentWarning),
    extensionPkg: r.extension ? r.extension.pkgName : undefined,
  }
}

export function mapExtension(r: RawExtension): Extension {
  return {
    pkgName: r.pkgName,
    name: r.name,
    lang: r.lang,
    versionName: r.versionName,
    iconPath: r.iconUrl || '',
    isInstalled: !!r.isInstalled,
    hasUpdate: !!r.hasUpdate,
    isObsolete: !!r.isObsolete,
    contentWarning: warning(r.contentWarning),
    storeUrl: opt(r.storeIndexUrl),
  }
}

export function mapStore(r: RawStore): ExtensionStore {
  return { name: r.name, indexUrl: r.indexUrl, badge: r.badgeLabel || '' }
}

export function mapCategory(r: RawCategory): Category {
  return {
    id: r.id,
    name: r.name,
    order: r.order,
    isDefault: r.id === 0 || !!r.isDefaultCategory,
  }
}

export function mapSeries(r: RawManga): Series {
  return {
    id: r.id,
    sourceId: String(r.sourceId),
    title: r.title,
    coverPath: r.thumbnailUrl || '',
    inLibrary: !!r.inLibrary,
    initialized: !!r.initialized,
    author: opt(r.author),
    artist: opt(r.artist),
    description: opt(r.description),
    genres: r.genre || [],
    status: (r.status && STATUS[r.status]) || 'unknown',
    unreadCount: r.unreadCount || 0,
    downloadCount: r.downloadCount || 0,
    bookmarkCount: r.bookmarkCount || 0,
    categoryIds: r.categories ? r.categories.nodes.map((c) => c.id) : [],
    inLibraryAt: r.inLibrary ? secondsToMs(r.inLibraryAt) : 0,
    lastReadAt: r.lastReadChapter ? secondsToMs(r.lastReadChapter.lastReadAt) : 0,
    latestUploadAt: r.latestUploadedChapter ? longToNumber(r.latestUploadedChapter.uploadDate) : 0,
    sourceName: r.source && r.source.displayName ? r.source.displayName : undefined,
    url: opt(r.realUrl),
  }
}

export function mapChapter(r: RawChapter): Chapter {
  const n = r.chapterNumber
  return {
    id: r.id,
    seriesId: r.mangaId,
    name: r.name,
    number: typeof n === 'number' ? n : -1,
    scanlator: opt(r.scanlator),
    uploadDate: longToNumber(r.uploadDate),
    sourceOrder: r.sourceOrder || 0,
    isRead: !!r.isRead,
    isBookmarked: !!r.isBookmarked,
    isDownloaded: !!r.isDownloaded,
    lastPageRead: r.lastPageRead && r.lastPageRead > 0 ? r.lastPageRead : 0,
    pageCount: r.pageCount && r.pageCount > 0 ? r.pageCount : 0,
    lastReadAt: secondsToMs(r.lastReadAt),
    fetchedAt: secondsToMs(r.fetchedAt),
  }
}

/** Chapters with their `manga` (Updates, History); entries without one are dropped. */
export function mapChaptersWithSeries(nodes: RawChapter[]): ChapterWithSeries[] {
  const out: ChapterWithSeries[] = []
  for (const r of nodes) {
    if (!r.manga) continue
    out.push({ chapter: mapChapter(r), series: mapSeries(r.manga) })
  }
  return out
}

/** History shows each series once, at its most recently read chapter (input is newest first). */
export function latestPerSeries(items: ChapterWithSeries[]): ChapterWithSeries[] {
  const seen: { [id: number]: true } = {}
  const out: ChapterWithSeries[] = []
  for (const it of items) {
    if (seen[it.series.id]) continue
    seen[it.series.id] = true
    out.push(it)
  }
  return out
}

export function mapPages(paths: string[]): Page[] {
  return paths.map((path, index) => ({ index, path }))
}

// ---- filters --------------------------------------------------------------------------

function triFromRaw(v: string | undefined): TriState {
  if (v === 'INCLUDE') return 'include'
  if (v === 'EXCLUDE') return 'exclude'
  return 'ignore'
}

function triToRaw(v: TriState): 'IGNORE' | 'INCLUDE' | 'EXCLUDE' {
  return v === 'include' ? 'INCLUDE' : v === 'exclude' ? 'EXCLUDE' : 'IGNORE'
}

export function mapFilter(r: RawFilter): SourceFilter {
  switch (r.__typename) {
    case 'HeaderFilter': return { kind: 'header', name: r.name }
    case 'SeparatorFilter': return { kind: 'separator', name: r.name }
    case 'CheckBoxFilter': return { kind: 'checkbox', name: r.name, default: !!r.checkBoxDefault }
    case 'TriStateFilter': return { kind: 'tristate', name: r.name, default: triFromRaw(r.triStateDefault) }
    case 'TextFilter': return { kind: 'text', name: r.name, default: r.textDefault || '' }
    case 'SelectFilter': return { kind: 'select', name: r.name, default: r.selectDefault || 0, values: r.values || [] }
    case 'SortFilter':
      return {
        kind: 'sort',
        name: r.name,
        values: r.values || [],
        default: r.sortDefault ? { index: r.sortDefault.index, ascending: !!r.sortDefault.ascending } : null,
      }
    case 'GroupFilter': return { kind: 'group', name: r.name, filters: (r.filters || []).map(mapFilter) }
    default: return { kind: 'header', name: r.name || '' }
  }
}

/** The starting value of each filter (groups: an array with one value per child). */
export function defaultFilterValues(filters: SourceFilter[]): FilterValue[] {
  return filters.map((f): FilterValue => {
    switch (f.kind) {
      case 'checkbox': case 'tristate': case 'text': case 'select': return f.default
      case 'sort': return f.default
      case 'group': return defaultFilterValues(f.filters)
      default: return null
    }
  })
}

function sameSort(a: FilterValue, b: SortValue | null): boolean {
  const s = a as SortValue | null
  if (!s || !b) return s === b
  return s.index === b.index && s.ascending === b.ascending
}

/** One FilterChange (without a position) when `value` differs from the filter's default. */
function changeFor(f: SourceFilter, value: FilterValue): Omit<FilterChange, 'position'> | null {
  switch (f.kind) {
    case 'checkbox': return value !== f.default ? { checkBoxState: !!value } : null
    case 'tristate': return value !== f.default ? { triState: triToRaw(value as TriState) } : null
    case 'text': return value !== f.default && value !== '' ? { textState: String(value) } : null
    case 'select': return value !== f.default ? { selectState: Number(value) } : null
    case 'sort': {
      if (value == null || sameSort(value, f.default)) return null
      const s = value as SortValue
      return { sortState: { index: s.index, ascending: s.ascending } }
    }
    default: return null
  }
}

/**
 * The FilterChangeInput list for Suwayomi: only filters that differ from their defaults, a
 * group child as `{ position: group, groupChange: { position: child, ... } }`.
 */
export function filterChanges(filters: SourceFilter[], values: FilterValue[]): FilterChange[] {
  const out: FilterChange[] = []
  filters.forEach((f, i) => {
    const v = values[i]
    if (f.kind === 'group') {
      const children = (v as FilterValue[]) || []
      f.filters.forEach((child, j) => {
        const c = changeFor(child, children[j])
        if (c) out.push({ position: i, groupChange: Object.assign({ position: j }, c) })
      })
      return
    }
    const c = changeFor(f, v)
    if (c) out.push(Object.assign({ position: i }, c))
  })
  return out
}

/** How many filters differ from their defaults (the badge on the Filter button). */
export function countChanged(filters: SourceFilter[], values: FilterValue[]): number {
  return filterChanges(filters, values).length
}

// ---- download queue -------------------------------------------------------------------

export interface RawDownloadStatus {
  state?: string
  queue: {
    progress?: number | null
    state: string
    tries?: number | null
    chapter: { id: number; name: string; chapterNumber?: number | null; mangaId: number; manga?: { title: string; thumbnailUrl?: string | null } | null }
  }[]
}

const DOWNLOAD_STATES = ['queued', 'downloading', 'finished', 'error']

export function mapDownloadStatus(r: RawDownloadStatus): DownloadStatus {
  return {
    running: (r.state || '').toUpperCase() !== 'STOPPED',
    items: r.queue.map((q) => {
      const state = q.state.toLowerCase()
      const p = typeof q.progress === 'number' && isFinite(q.progress) ? Math.max(0, Math.min(1, q.progress)) : 0
      const n = q.chapter.chapterNumber
      return {
        chapterId: q.chapter.id,
        seriesId: q.chapter.mangaId,
        seriesTitle: q.chapter.manga ? q.chapter.manga.title : '',
        coverPath: (q.chapter.manga && q.chapter.manga.thumbnailUrl) || '',
        chapterName: q.chapter.name,
        chapterNumber: typeof n === 'number' ? n : -1,
        progress: state === 'finished' ? 1 : p,
        state: (DOWNLOAD_STATES.indexOf(state) >= 0 ? state : 'queued') as DownloadStatus['items'][number]['state'],
        tries: q.tries && q.tries > 0 ? q.tries : 0,
      }
    }),
  }
}
