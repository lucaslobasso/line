// Fixtures are real responses from Suwayomi-Server v2.4.2366 with the MangaDex (Keiyoushi)
// extension, trimmed to a few entries.
import { describe, expect, it } from 'vitest'
import extensionsFx from './fixtures/extensions.json'
import filtersFx from './fixtures/filters.json'
import historyFx from './fixtures/history.json'
import libraryFx from './fixtures/library.json'
import mangaFx from './fixtures/manga-and-chapters.json'
import pagesFx from './fixtures/pages.json'
import searchFx from './fixtures/search.json'
import sourcesFx from './fixtures/sources.json'
import updatesFx from './fixtures/updates.json'
import {
  countChanged, defaultFilterValues, filterChanges, latestPerSeries, longToNumber, mapCategory, mapChapter,
  mapChaptersWithSeries, mapDownloadStatus, mapExtension, mapFilter, mapPages, mapSeries, mapSource, mapStore,
} from './suwayomi-map'
import type { RawChapter, RawFilter, RawManga } from './suwayomi-map'
import type { FilterValue, SourceFilter } from './types'

describe('sources and extensions', () => {
  it('maps a source', () => {
    const s = mapSource(sourcesFx.data.sources.nodes[0])
    expect(s).toEqual({
      id: '2499283573021220255',
      name: 'MangaDex',
      displayName: 'MangaDex (EN)',
      lang: 'en',
      iconPath: '/api/v1/extension/icon/eu.kanade.tachiyomi.extension.all.mangadex',
      supportsLatest: true,
      isConfigurable: true,
      contentWarning: 'mixed',
      extensionPkg: 'eu.kanade.tachiyomi.extension.all.mangadex',
    })
  })

  it('maps installed and available extensions', () => {
    const [dex, asura] = extensionsFx.data.extensions.nodes.map(mapExtension)
    expect(dex.isInstalled).toBe(true)
    expect(dex.lang).toBe('all')
    expect(dex.storeUrl).toBe('https://github.com/keiyoushi/extensions/raw/repo/index.pb')
    expect(asura.isInstalled).toBe(false)
    expect(asura.contentWarning).toBe('safe')
  })

  it('maps an extension store', () => {
    expect(mapStore(extensionsFx.data.extensionStores.nodes[0])).toEqual({
      name: 'Keiyoushi', indexUrl: 'https://github.com/keiyoushi/extensions/raw/repo/index.pb', badge: 'KEI',
    })
  })
})

describe('series', () => {
  it('maps a search result card (not initialized yet)', () => {
    const s = mapSeries(searchFx.data.fetchSourceManga.mangas[3] as RawManga)
    expect(s.id).toBe(4)
    expect(s.title).toBe('Yotsuba&!')
    expect(s.coverPath).toBe('/api/v1/manga/4/thumbnail')
    expect(s.initialized).toBe(false)
    expect(s.status).toBe('unknown')
    expect(s.genres).toEqual([])
    expect(s.author).toBeUndefined()
    expect(s.inLibraryAt).toBe(0)
  })

  it('maps full details', () => {
    const s = mapSeries(mangaFx.data.fetchMangaAndChapters.manga as RawManga)
    expect(s.status).toBe('hiatus')
    expect(s.author).toBe('Azuma Kiyohiko')
    expect(s.genres).toContain('Slice of Life')
    expect(s.unreadCount).toBe(137)
    expect(s.sourceName).toBe('MangaDex (EN)')
    expect(s.url).toContain('mangadex.org')
  })

  it('maps a library entry with seconds-based timestamps to ms', () => {
    const s = mapSeries(libraryFx.data.mangas.nodes[0] as RawManga)
    expect(s.inLibrary).toBe(true)
    expect(s.inLibraryAt).toBe(1795158192000)
    expect(s.lastReadAt).toBe(1795158197000)
    // uploadDate is already ms
    expect(s.latestUploadAt).toBe(1793947373000)
    expect(s.categoryIds).toEqual([])
  })
})

describe('chapters and pages', () => {
  it('maps a chapter; unknown page count (-1) becomes 0', () => {
    const c = mapChapter(mangaFx.data.fetchMangaAndChapters.chapters[0] as RawChapter)
    expect(c).toEqual({
      id: 1,
      seriesId: 4,
      name: 'Vol.1 Ch.1 - Yotsuba & Moving',
      number: 1,
      scanlator: 'Momotato',
      uploadDate: 1517855038000,
      sourceOrder: 1,
      isRead: false,
      isBookmarked: false,
      isDownloaded: false,
      lastPageRead: 0,
      pageCount: 0,
      lastReadAt: 0,
      fetchedAt: 0,
    })
  })

  it('maps pages to indexed paths', () => {
    expect(mapPages(pagesFx.data.fetchChapterPages.pages)).toEqual([
      { index: 0, path: '/api/v1/manga/4/chapter/1/page/0' },
      { index: 1, path: '/api/v1/manga/4/chapter/1/page/1' },
      { index: 2, path: '/api/v1/manga/4/chapter/1/page/2' },
    ])
  })

  it('maps updates with their series', () => {
    const items = mapChaptersWithSeries(updatesFx.data.chapters.nodes as RawChapter[])
    expect(items.length).toBe(2)
    expect(items[0].chapter.number).toBe(114)
    expect(items[0].chapter.fetchedAt).toBe(1795158085000)
    expect(items[0].series.title).toBe('Yotsuba&!')
  })

  it('history keeps one entry per series, the most recent', () => {
    const items = mapChaptersWithSeries(historyFx.data.chapters.nodes as RawChapter[])
    expect(items.length).toBe(2)
    const latest = latestPerSeries(items)
    expect(latest.length).toBe(1)
    expect(latest[0].chapter.id).toBe(1)
  })

  it('drops chapters without a series', () => {
    expect(mapChaptersWithSeries([{ id: 1, mangaId: 1, name: 'x' }])).toEqual([])
  })
})

describe('misc', () => {
  it('parses LongStrings', () => {
    expect(longToNumber('1795158192')).toBe(1795158192)
    expect(longToNumber(null)).toBe(0)
    expect(longToNumber('nope')).toBe(0)
  })

  it('marks the Default category', () => {
    expect(mapCategory({ id: 0, name: 'Default', order: 0, default: true }).isDefault).toBe(true)
    expect(mapCategory({ id: 3, name: 'Reading', order: 1, default: false }).isDefault).toBe(false)
  })
})

describe('filters', () => {
  const filters = (filtersFx.data.source.filters as RawFilter[]).map(mapFilter)

  it('maps every filter kind of the MangaDex source', () => {
    expect(filters[0]).toEqual({ kind: 'checkbox', name: 'Has available chapters', default: false })
    const rating = filters[2] as Extract<SourceFilter, { kind: 'group' }>
    expect(rating.kind).toBe('group')
    expect(rating.filters[0]).toEqual({ kind: 'checkbox', name: 'Safe', default: true })
    const sort = filters.find((f) => f.kind === 'sort') as Extract<SourceFilter, { kind: 'sort' }>
    expect(sort.default).toEqual({ index: 5, ascending: false })
    expect(sort.values[0]).toBe('Alphabetic')
    const select = filters.find((f) => f.kind === 'select') as Extract<SourceFilter, { kind: 'select' }>
    expect(select.values).toContain('Week')
    const content = filters.find((f) => f.name === 'Content') as Extract<SourceFilter, { kind: 'group' }>
    expect(content.filters[0]).toEqual({ kind: 'tristate', name: 'Gore', default: 'ignore' })
  })

  it('sends nothing while every filter is at its default', () => {
    const values = defaultFilterValues(filters)
    expect(filterChanges(filters, values)).toEqual([])
    expect(countChanged(filters, values)).toBe(0)
  })

  it('builds FilterChangeInput for top-level and group children', () => {
    const values = defaultFilterValues(filters)
    values[0] = true
    const rating = values[2] as FilterValue[]
    rating[2] = true // Erotica on
    rating[0] = false // Safe off
    const sortIndex = filters.findIndex((f) => f.kind === 'sort')
    values[sortIndex] = { index: 0, ascending: true }
    const contentIndex = filters.findIndex((f) => f.name === 'Content')
    ;(values[contentIndex] as FilterValue[])[0] = 'exclude'

    expect(filterChanges(filters, values)).toEqual([
      { position: 0, checkBoxState: true },
      { position: 2, groupChange: { position: 0, checkBoxState: false } },
      { position: 2, groupChange: { position: 2, checkBoxState: true } },
      { position: sortIndex, sortState: { index: 0, ascending: true } },
      { position: contentIndex, groupChange: { position: 0, triState: 'EXCLUDE' } },
    ])
  })

  it('handles text and select filters', () => {
    const fs: SourceFilter[] = [
      { kind: 'text', name: 'Author', default: '' },
      { kind: 'select', name: 'Type', default: 0, values: ['Any', 'Manga'] },
      { kind: 'header', name: 'Note' },
    ]
    expect(filterChanges(fs, ['Azuma', 1, null])).toEqual([
      { position: 0, textState: 'Azuma' },
      { position: 1, selectState: 1 },
    ])
  })
})

describe('mapDownloadStatus', () => {
  it('maps the queue, clamps progress and defaults unknown states', () => {
    const s = mapDownloadStatus({
      state: 'STOPPED',
      queue: [
        { progress: 1.4, state: 'DOWNLOADING', tries: 0, chapter: { id: 1, name: 'Ch 1', chapterNumber: 1, mangaId: 9, manga: { title: 'Berserk', thumbnailUrl: '/c.jpg' } } },
        { progress: null, state: 'ERROR', tries: 2, chapter: { id: 2, name: 'Ch 2', chapterNumber: null, mangaId: 9 } },
        { progress: 0.2, state: 'FINISHED', chapter: { id: 3, name: 'Ch 3', mangaId: 9 } },
      ],
    })
    expect(s.running).toBe(false)
    expect(s.items[0]).toMatchObject({ seriesTitle: 'Berserk', coverPath: '/c.jpg', progress: 1, state: 'downloading' })
    expect(s.items[1]).toMatchObject({ chapterNumber: -1, state: 'error', tries: 2, progress: 0 })
    expect(s.items[2].progress).toBe(1)
    expect(mapDownloadStatus({ queue: [] }).running).toBe(true)
  })
})
