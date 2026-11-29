// MangaApi over Suwayomi-Server's GraphQL API, reached through the Line server's proxy
// (`/suwayomi/api/graphql`, docs/api.md). Queries are written against the v2.x schema;
// suwayomi-map.ts does the translation.

import { gate401, gateInit, media } from './gate'
import { joinUrl } from './server'
import {
  filterChanges, latestPerSeries, mapDownloadStatus, mapCategory, mapChapter, mapChaptersWithSeries, mapExtension, mapFilter,
  mapPages, mapSeries, mapSource, mapStore,
} from './suwayomi-map'
import type { RawCategory, RawDownloadStatus, RawChapter, RawExtension, RawFilter, RawManga, RawSource, RawStore } from './suwayomi-map'
import type {
  BrowseKind, Category, Chapter, ChapterPatch, DownloadQueueItem, DownloadStatus, Extension, ExtensionStore, FilterValue,
  HistoryItem, LibraryUpdateProgress, MangaApi, Page, Series, Source, SourceFilter, SourcePage, UpdateItem,
} from './types'

export const SUWAYOMI_PREFIX = '/suwayomi'

// ---- fragments ------------------------------------------------------------------------

const SOURCE_FIELDS = 'id name displayName lang iconUrl supportsLatest isConfigurable contentWarning extension { pkgName }'
const EXTENSION_FIELDS = 'pkgName name lang versionName iconUrl isInstalled hasUpdate isObsolete contentWarning storeIndexUrl'
const MANGA_CARD = 'id sourceId title thumbnailUrl inLibrary initialized'
const MANGA_FIELDS = MANGA_CARD +
  ' author artist description genre status unreadCount downloadCount bookmarkCount inLibraryAt realUrl' +
  ' categories { nodes { id } } source { displayName }'
const LIBRARY_FIELDS = MANGA_CARD +
  ' status genre unreadCount downloadCount bookmarkCount inLibraryAt categories { nodes { id } }' +
  ' lastReadChapter { lastReadAt } latestUploadedChapter { uploadDate } source { displayName }'
const CHAPTER_FIELDS = 'id mangaId name chapterNumber scanlator uploadDate sourceOrder isRead isBookmarked' +
  ' isDownloaded lastPageRead pageCount lastReadAt fetchedAt'
const FILTER_LEAF = '__typename' +
  ' ... on HeaderFilter { name } ... on SeparatorFilter { name }' +
  ' ... on CheckBoxFilter { name checkBoxDefault: default }' +
  ' ... on TriStateFilter { name triStateDefault: default }' +
  ' ... on TextFilter { name textDefault: default }' +
  ' ... on SelectFilter { name selectDefault: default values }' +
  ' ... on SortFilter { name values sortDefault: default { index ascending } }'
const FILTER_FIELDS = FILTER_LEAF + ' ... on GroupFilter { name filters { ' + FILTER_LEAF + ' } }'

export class GraphQLError extends Error {}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Vars = { [k: string]: any }

export class SuwayomiApi implements MangaApi {
  /**
   * @param base Line server base URL ('' = same origin).
   * @param tvImages Route images through `/api/img` so the server can downscale them (TV).
   */
  constructor(public readonly base: string, private readonly tvImages = false) {}

  private get endpoint(): string {
    return joinUrl(this.base, SUWAYOMI_PREFIX + '/api/graphql')
  }

  gql<T>(query: string, variables?: Vars): Promise<T> {
    const gi = gateInit()
    return fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...gi.headers },
      credentials: gi.credentials,
      body: JSON.stringify({ query, variables: variables || {} }),
    }).then(
      (res) => res.text().then((text) => {
        gate401(res.status)
        let body: { data?: T; errors?: { message: string }[] } | null = null
        try {
          body = text ? JSON.parse(text) : null
        } catch (e) {
          body = null
        }
        // The Line proxy answers 502/503/504 when Suwayomi is down: same as no network (progress gets queued).
        if (res.status === 502 || res.status === 503 || res.status === 504) throw new GraphQLError('Cannot reach the manga server (' + res.status + ')')
        if (body && body.errors && body.errors.length) throw new GraphQLError(body.errors[0].message)
        if (!res.ok || !body || !body.data) throw new GraphQLError('Suwayomi error ' + res.status)
        return body.data
      }),
      () => { throw new GraphQLError('Cannot reach the manga server') },
    )
  }

  imageUrl(path: string, width?: number): string {
    if (!path) return ''
    if (/^[a-z]+:\/\//i.test(path)) return path
    if (this.tvImages) {
      return media(joinUrl(this.base, '/api/img?u=' + encodeURIComponent(path) + (width ? '&w=' + width : '')))
    }
    return media(joinUrl(this.base, SUWAYOMI_PREFIX + path))
  }

  serverVersion(): Promise<string> {
    return this.gql<{ aboutServer: { version: string } }>('{ aboutServer { version } }')
      .then((d) => d.aboutServer.version)
  }

  // ---- library ------------------------------------------------------------------------

  categories(): Promise<Category[]> {
    return this.gql<{ categories: { nodes: RawCategory[] } }>(
      '{ categories(order: [{ by: ORDER }]) { nodes { id name order default } } }',
    ).then((d) => d.categories.nodes.map(mapCategory))
  }

  library(): Promise<Series[]> {
    return this.gql<{ mangas: { nodes: RawManga[] } }>(
      '{ mangas(condition: { inLibrary: true }, order: [{ by: TITLE }]) { nodes { ' + LIBRARY_FIELDS + ' } } }',
    ).then((d) => d.mangas.nodes.map(mapSeries))
  }

  setInLibrary(seriesId: number, inLibrary: boolean): Promise<void> {
    return this.gql(
      'mutation($id: Int!, $v: Boolean!) { updateManga(input: { id: $id, patch: { inLibrary: $v } }) { manga { id } } }',
      { id: seriesId, v: inLibrary },
    ).then(() => undefined)
  }

  setCategories(seriesId: number, categoryIds: number[]): Promise<void> {
    const ids = categoryIds.filter((id) => id !== 0)
    return this.gql(
      'mutation($id: Int!, $add: [Int!]) { updateMangaCategories(input: { id: $id, patch: { clearCategories: true, addToCategories: $add } }) { manga { id } } }',
      { id: seriesId, add: ids },
    ).then(() => undefined)
  }

  createCategory(name: string): Promise<Category> {
    return this.gql<{ createCategory: { category: RawCategory } }>(
      'mutation($n: String!) { createCategory(input: { name: $n }) { category { id name order default } } }',
      { n: name },
    ).then((d) => mapCategory(d.createCategory.category))
  }

  renameCategory(id: number, name: string): Promise<void> {
    return this.gql(
      'mutation($id: Int!, $n: String!) { updateCategory(input: { id: $id, patch: { name: $n } }) { category { id } } }',
      { id, n: name },
    ).then(() => undefined)
  }

  deleteCategory(id: number): Promise<void> {
    return this.gql(
      'mutation($id: Int!) { deleteCategory(input: { categoryId: $id }) { category { id } } }',
      { id },
    ).then(() => undefined)
  }

  /** Moves a category; `position` is 1-based among the user categories (Default is not counted). */
  moveCategory(id: number, position: number): Promise<void> {
    return this.gql(
      'mutation($id: Int!, $p: Int!) { updateCategoryOrder(input: { id: $id, position: $p }) { categories { id } } }',
      { id, p: position },
    ).then(() => undefined)
  }

  updates(limit: number, offset?: number): Promise<UpdateItem[]> {
    return this.gql<{ chapters: { nodes: RawChapter[] } }>(
      'query($first: Int, $offset: Int) { chapters(filter: { inLibrary: { equalTo: true } },' +
        ' order: [{ by: FETCHED_AT, byType: DESC }, { by: SOURCE_ORDER, byType: DESC }], first: $first, offset: $offset)' +
        ' { nodes { ' + CHAPTER_FIELDS + ' manga { ' + MANGA_CARD + ' } } } }',
      { first: limit, offset: offset || 0 },
    ).then((d) => mapChaptersWithSeries(d.chapters.nodes))
  }

  history(limit: number): Promise<HistoryItem[]> {
    // Several chapters of one series can be recent; ask for more and keep one per series.
    return this.gql<{ chapters: { nodes: RawChapter[] } }>(
      'query($first: Int) { chapters(filter: { lastReadAt: { greaterThan: "0" } },' +
        ' order: [{ by: LAST_READ_AT, byType: DESC }], first: $first)' +
        ' { nodes { ' + CHAPTER_FIELDS + ' manga { ' + MANGA_CARD + ' } } } }',
      { first: limit * 4 },
    ).then((d) => latestPerSeries(mapChaptersWithSeries(d.chapters.nodes)).slice(0, limit))
  }

  updateLibrary(): Promise<void> {
    return this.gql('mutation { updateLibrary(input: {}) { clientMutationId } }').then(() => undefined)
  }

  libraryUpdateProgress(): Promise<LibraryUpdateProgress> {
    return this.gql<{ libraryUpdateStatus: { jobsInfo: { isRunning: boolean; finishedJobs: number; totalJobs: number } } }>(
      '{ libraryUpdateStatus { jobsInfo { isRunning finishedJobs totalJobs } } }',
    ).then((d) => {
      const j = d.libraryUpdateStatus.jobsInfo
      return { running: j.isRunning, finished: j.finishedJobs, total: j.totalJobs }
    })
  }

  // ---- series + chapters ----------------------------------------------------------------

  series(id: number): Promise<Series> {
    return this.gql<{ manga: RawManga }>(
      'query($id: Int!) { manga(id: $id) { ' + MANGA_FIELDS + ' } }', { id },
    ).then((d) => mapSeries(d.manga))
  }

  refreshSeries(id: number, details: boolean, chapters: boolean): Promise<{ series: Series; chapters: Chapter[] }> {
    return this.gql<{ fetchMangaAndChapters: { manga: RawManga; chapters: RawChapter[] } }>(
      'mutation($id: Int!, $m: Boolean!, $c: Boolean!) { fetchMangaAndChapters(input: { id: $id, fetchManga: $m, fetchChapters: $c })' +
        ' { manga { ' + MANGA_FIELDS + ' } chapters { ' + CHAPTER_FIELDS + ' } } }',
      { id, m: details, c: chapters },
    ).then((d) => ({
      series: mapSeries(d.fetchMangaAndChapters.manga),
      chapters: d.fetchMangaAndChapters.chapters.map(mapChapter),
    }))
  }

  chapters(seriesId: number): Promise<Chapter[]> {
    return this.gql<{ chapters: { nodes: RawChapter[] } }>(
      'query($id: Int!) { chapters(condition: { mangaId: $id }, order: [{ by: SOURCE_ORDER, byType: DESC }]) { nodes { ' + CHAPTER_FIELDS + ' } } }',
      { id: seriesId },
    ).then((d) => d.chapters.nodes.map(mapChapter))
  }

  pages(chapterId: number): Promise<Page[]> {
    return this.gql<{ fetchChapterPages: { pages: string[] } }>(
      'mutation($id: Int!) { fetchChapterPages(input: { chapterId: $id }) { pages } }', { id: chapterId },
    ).then((d) => mapPages(d.fetchChapterPages.pages))
  }

  updateChapters(ids: number[], patch: ChapterPatch): Promise<void> {
    if (!ids.length) return Promise.resolve()
    return this.gql(
      'mutation($ids: [Int!]!, $p: UpdateChapterPatchInput!) { updateChapters(input: { ids: $ids, patch: $p }) { chapters { id } } }',
      { ids, p: patch },
    ).then(() => undefined)
  }

  download(chapterIds: number[]): Promise<void> {
    return this.gql(
      'mutation($ids: [Int!]!) { enqueueChapterDownloads(input: { ids: $ids }) { downloadStatus { state } } }',
      { ids: chapterIds },
    ).then(() => undefined)
  }

  deleteDownloads(chapterIds: number[]): Promise<void> {
    return this.gql(
      'mutation($ids: [Int!]!) { deleteDownloadedChapters(input: { ids: $ids }) { chapters { id } } }',
      { ids: chapterIds },
    ).then(() => undefined)
  }

  downloadQueue(): Promise<DownloadQueueItem[]> {
    return this.gql<{ downloadStatus: { queue: { progress: number; state: string; chapter: { id: number; mangaId: number } }[] } }>(
      '{ downloadStatus { queue { progress state chapter { id mangaId } } } }',
    ).then((d) => d.downloadStatus.queue.map((q) => ({
      chapterId: q.chapter.id,
      seriesId: q.chapter.mangaId,
      progress: q.progress,
      state: q.state.toLowerCase() as DownloadQueueItem['state'],
    })))
  }

  downloadStatus(): Promise<DownloadStatus> {
    return this.gql<{ downloadStatus: RawDownloadStatus }>(
      '{ downloadStatus { state queue { progress state tries chapter { id name chapterNumber mangaId manga { title thumbnailUrl } } } } }',
    ).then((d) => mapDownloadStatus(d.downloadStatus))
  }

  setDownloaderRunning(running: boolean): Promise<void> {
    return this.gql(running
      ? 'mutation { startDownloader(input: {}) { clientMutationId } }'
      : 'mutation { stopDownloader(input: {}) { clientMutationId } }').then(() => undefined)
  }

  dequeueDownloads(chapterIds: number[]): Promise<void> {
    if (!chapterIds.length) return Promise.resolve()
    return this.gql(
      'mutation($ids: [Int!]!) { dequeueChapterDownloads(input: { ids: $ids }) { clientMutationId } }',
      { ids: chapterIds },
    ).then(() => undefined)
  }

  clearDownloadQueue(): Promise<void> {
    return this.gql('mutation { clearDownloader(input: {}) { clientMutationId } }').then(() => undefined)
  }

  /** Suwayomi ignores a chapter that is still in the queue, so failed ones leave it first. */
  retryDownloads(chapterIds: number[]): Promise<void> {
    return this.dequeueDownloads(chapterIds).then(() => this.download(chapterIds))
  }

  // ---- sources + extensions -------------------------------------------------------------

  sources(): Promise<Source[]> {
    return this.gql<{ sources: { nodes: RawSource[] } }>(
      '{ sources { nodes { ' + SOURCE_FIELDS + ' } } }',
    ).then((d) => d.sources.nodes.map(mapSource).filter((s) => s.id !== '0'))
  }

  source(id: string): Promise<Source> {
    return this.gql<{ source: RawSource }>(
      'query($id: LongString!) { source(id: $id) { ' + SOURCE_FIELDS + ' } }', { id },
    ).then((d) => mapSource(d.source))
  }

  sourceFilters(id: string): Promise<SourceFilter[]> {
    return this.gql<{ source: { filters: RawFilter[] } }>(
      'query($id: LongString!) { source(id: $id) { filters { ' + FILTER_FIELDS + ' } } }', { id },
    ).then((d) => d.source.filters.map(mapFilter))
  }

  browse(sourceId: string, kind: BrowseKind, page: number, query?: string,
    filters?: SourceFilter[], values?: FilterValue[]): Promise<SourcePage> {
    const changes = filters && values && kind === 'search' ? filterChanges(filters, values) : []
    return this.gql<{ fetchSourceManga: { hasNextPage: boolean; mangas: RawManga[] } }>(
      'mutation($s: LongString!, $t: FetchSourceMangaType!, $p: Int!, $q: String, $f: [FilterChangeInput!]) {' +
        ' fetchSourceManga(input: { source: $s, type: $t, page: $p, query: $q, filters: $f })' +
        ' { hasNextPage mangas { ' + MANGA_CARD + ' } } }',
      { s: sourceId, t: kind.toUpperCase(), p: page, q: query || null, f: changes.length ? changes : null },
    ).then((d) => ({
      series: d.fetchSourceManga.mangas.map(mapSeries),
      hasNextPage: d.fetchSourceManga.hasNextPage,
    }))
  }

  extensions(refresh: boolean): Promise<Extension[]> {
    if (refresh) {
      return this.gql<{ fetchExtensions: { extensions: RawExtension[] } }>(
        'mutation { fetchExtensions(input: {}) { extensions { ' + EXTENSION_FIELDS + ' } } }',
      ).then((d) => d.fetchExtensions.extensions.map(mapExtension))
    }
    return this.gql<{ extensions: { nodes: RawExtension[] } }>(
      '{ extensions { nodes { ' + EXTENSION_FIELDS + ' } } }',
    ).then((d) => d.extensions.nodes.map(mapExtension))
  }

  private patchExtension(pkgName: string, patch: Vars): Promise<void> {
    return this.gql(
      'mutation($id: String!, $p: UpdateExtensionPatchInput!) { updateExtension(input: { id: $id, patch: $p }) { extension { pkgName } } }',
      { id: pkgName, p: patch },
    ).then(() => undefined)
  }

  installExtension(pkgName: string): Promise<void> {
    return this.patchExtension(pkgName, { install: true })
  }

  updateExtension(pkgName: string): Promise<void> {
    return this.patchExtension(pkgName, { update: true })
  }

  uninstallExtension(pkgName: string): Promise<void> {
    return this.patchExtension(pkgName, { uninstall: true })
  }

  extensionStores(): Promise<ExtensionStore[]> {
    return this.gql<{ extensionStores: { nodes: RawStore[] } }>(
      '{ extensionStores { nodes { name indexUrl badgeLabel } } }',
    ).then((d) => d.extensionStores.nodes.map(mapStore))
  }

  addExtensionStore(indexUrl: string): Promise<void> {
    return this.gql(
      'mutation($u: String!) { addExtensionStore(input: { indexUrl: $u }) { clientMutationId } }', { u: indexUrl },
    ).then(() => undefined)
  }

  removeExtensionStore(indexUrl: string): Promise<void> {
    return this.gql(
      'mutation($u: String!) { removeExtensionStore(input: { indexUrl: $u }) { clientMutationId } }', { u: indexUrl },
    ).then(() => undefined)
  }
}
