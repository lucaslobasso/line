// Series detail: cover, description, genres, library + categories, and the chapter list with
// read state, bookmarks, "mark previous as read" and downloads to the server.

import { useEffect, useRef, useState } from 'preact/hooks'
import { isSourceMissing, loadErrorText } from '../../api/restore-extensions'
import type { Category, Chapter, Series } from '../../api/types'
import { downloadChapter, isDownloading, offlineSupported, removeOffline } from '../../offline/downloads'
import { useOffline } from '../../offline/hooks'
import { chapterKey, nextUnread } from '../../offline/index-store'
import { offlineIndex } from '../../offline/sync'
import { isTizen } from '../../platform'
import { MODE_LABEL, READER_MODES } from '../../reader/paging'
import type { ReaderMode } from '../../reader/paging'
import { loadSeriesMode, saveSeriesMode } from '../../store'
import { requestExtensionsTab } from '../browse-intent'
import { ScreenFrame, useApp, useKeys } from '../app'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import {
  Button, Chip, Cover, Header, Icon, Message, Row, Sheet, Spinner, Toggle, chapterLabel, errorText, joinDot, useAsync, useFirstFocus,
  useReactivated,
} from '../components'
import { continueChapter, filterChapters, selectionInfo, toggleAll, toggleSelected } from '../chapters'
import type { ChapterFilter } from '../chapters'
import { ChapterRow } from './items'

const STATUS_LABEL: { [k: string]: string } = {
  ongoing: 'Ongoing', completed: 'Completed', licensed: 'Licensed', finished: 'Publishing finished',
  cancelled: 'Cancelled', hiatus: 'On hiatus', unknown: '',
}

export function SeriesScreen(props: { active: boolean; id: number }) {
  const { manga, nav, toast } = useApp()
  const [series, setSeries] = useState<Series | null>(null)
  const [chapters, setChapters] = useState<Chapter[] | null>(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [newestFirst, setNewestFirst] = useState(true)
  const [filter, setFilter] = useState<ChapterFilter>('all')
  const [menu, setMenu] = useState<Chapter | null>(null)
  const [sheet, setSheet] = useState<'categories' | 'more' | 'mode' | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [clamped, setClamped] = useState(false)
  const descRef = useRef<HTMLDivElement>(null)
  // null = not selecting; otherwise the chosen chapter ids.
  const [selected, setSelected] = useState<number[] | null>(null)
  const [queued, setQueued] = useState<{ [id: number]: true }>({})
  const pollTimer = useRef(0)
  useOffline()
  useFirstFocus(!!series && !!chapters, props.active)
  // Back leaves select mode first.
  useKeys((a) => {
    if (a === 'back' && selected && !menu && !sheet) {
      setSelected(null)
      return true
    }
    return false
  }, props.active && !!selected)

  // Is the description longer than its three lines? (Measured while collapsed; kept once open.)
  const desc = series ? series.description : ''
  useEffect(() => {
    const el = descRef.current
    if (el && !expanded) setClamped(el.scrollHeight > el.clientHeight + 1)
  }, [desc, expanded, !!series])

  const refresh = (details: boolean) => {

    setRefreshing(true)
    return manga.refreshSeries(props.id, details, true).then(
      (r) => { setSeries(r.series); setChapters(r.chapters) },
      (e) => { toast(errorText(e)); setChapters((c) => c || []) },
    ).then(() => setRefreshing(false))
  }

  const page = useRef<HTMLDivElement>(null)
  // Pull down: fetch the chapter list and details from the source (same as the header's refresh button).
  usePullRefresh(page, () => refresh(true), { enabled: props.active && !refreshing && !sheet && !menu })

  const reloadChapters = () => manga.chapters(props.id).then(setChapters, () => undefined)

  useEffect(() => {
    let live = true
    manga.series(props.id).then((s) => {
      if (!live) return
      setSeries(s)
      if (!s.initialized) return refresh(true)
      return manga.chapters(props.id).then((c) => {
        if (!live) return
        if (c.length) setChapters(c)
        else return refresh(false)
      })
    }).then(undefined, (e) => { if (live) setError(loadErrorText(e)) })
    return () => { live = false; window.clearTimeout(pollTimer.current) }
  }, [manga, props.id])

  // Back from the reader: read state moved on.
  useReactivated(props.active, () => {
    reloadChapters()
    manga.series(props.id).then(setSeries, () => undefined)
  })

  // While chapters download on the server, watch the queue and refresh when it drains.
  const poll = () => {
    manga.downloadQueue().then((q) => {
      const mine: { [id: number]: true } = {}
      q.filter((d) => d.seriesId === props.id && d.state !== 'finished' && d.state !== 'error')
        .forEach((d) => { mine[d.chapterId] = true })
      setQueued(mine)
      reloadChapters()
      if (Object.keys(mine).length) pollTimer.current = window.setTimeout(poll, 2500)
    }, () => undefined)
  }

  const download = (ids: number[]) => {
    if (!ids.length) {
      toast('Nothing to download')
      return
    }
    manga.download(ids).then(() => {
      toast(ids.length === 1 ? 'Downloading to the server' : ids.length + ' chapters queued')
      const q = Object.assign({}, queued)
      ids.forEach((id) => { q[id] = true })
      setQueued(q)
      window.clearTimeout(pollTimer.current)
      pollTimer.current = window.setTimeout(poll, 1500)
    }, (e) => toast(errorText(e)))
  }

  const patch = (ids: number[], p: { isRead?: boolean; isBookmarked?: boolean }) => {
    // Optimistic: flip locally, then confirm with the server's state.
    setChapters((cs) => cs && cs.map((c) => (ids.indexOf(c.id) >= 0 ? Object.assign({}, c, p) : c)))
    manga.updateChapters(ids, p).then(() => {
      reloadChapters()
      manga.series(props.id).then(setSeries, () => undefined)
    }, (e) => { toast(errorText(e)); reloadChapters() })
  }

  const toggleLibrary = () => {
    if (!series) return
    const add = !series.inLibrary
    manga.setInLibrary(series.id, add).then(() => {
      setSeries(Object.assign({}, series, { inLibrary: add }))
      toast(add ? 'Added to library' : 'Removed from library')
      if (add) {
        manga.categories().then((cats) => { if (cats.some((c) => !c.isDefault)) setSheet('categories') }, () => undefined)
      }
    }, (e) => toast(errorText(e)))
  }

  const open = (c: Chapter) => nav.push({ name: 'reader', seriesId: props.id, chapterId: c.id })

  const offlineDownload = (list: Chapter[]) => {
    if (!series) return
    if (!list.length) {
      toast('Nothing to download')
      return
    }
    toast(list.length === 1 ? 'Downloading for offline' : 'Downloading ' + list.length + ' chapters for offline')
    // One at a time keeps a tablet's connection and storage calm.
    list.reduce((p, c) => p.then(() => downloadChapter(manga, series, c).then(undefined, (e) => { toast('Download failed: ' + errorText(e)) })), Promise.resolve())
      .then(() => toast('Offline download finished'))
  }

  if (error) {
    return (
      <ScreenFrame active={props.active}>
        <Header back title="Series" />
        <Message error text={error} first={!isSourceMissing(error)} onRetry={() => { setError(''); refresh(true) }}>
          {isSourceMissing(error) ? <Button first icon="extension" onClick={() => { requestExtensionsTab(); nav.tab('search') }}>Open Extensions</Button> : null}
        </Message>
      </ScreenFrame>
    )
  }
  if (!series) {
    return (
      <ScreenFrame active={props.active}>
        <Header back title="" />
        <Spinner />
      </ScreenFrame>
    )
  }

  const all = chapters || []
  const resume = continueChapter(all)
  const started = all.some((c) => c.isRead || c.lastPageRead > 0)
  const shown = filterChapters(all, filter, newestFirst)
  const sel = selected || []
  const info = selectionInfo(all, sel)
  const selectedIds = all.filter((c) => sel.indexOf(c.id) >= 0).map((c) => c.id)
  const bulk = (fn: (ids: number[]) => void) => {
    fn(selectedIds)
    setSelected(null)
  }
  const unreadNotDownloaded = all.filter((c) => !c.isRead && !c.isDownloaded).map((c) => c.id)

  return (
    <ScreenFrame active={props.active}>
      <Header back title={series.title}>
        <Button class="btn-icon btn-ghost" icon="refresh" label="Refresh from source" onClick={() => refresh(true)} disabled={refreshing} />
        <Button class="btn-icon btn-ghost" icon="more-vertical" label="More" onClick={() => setSheet('more')} />
      </Header>
      <div class="page series-page" data-vscroll="" ref={page}>
        <section class="series-hero">
          <div class="series-cover"><Cover path={series.coverPath} title={series.title} width={480} /></div>
          <div class="series-info">
            <h2 class="series-title">{series.title}</h2>
            <div class="series-meta">{joinDot([series.author, series.artist !== series.author ? series.artist : null])}</div>
            <div class="series-meta">{joinDot([STATUS_LABEL[series.status], series.sourceName])}</div>
            <div class="series-actions">
              {resume ? (
                <Button primary first icon="play" onClick={() => nav.push({ name: 'reader', seriesId: props.id, chapterId: resume.id, keepPlace: resume.isRead })}>
                  {started ? 'Resume ' + chapterLabel(resume).replace(/^Vol\.\S+\s+/, '') : 'Start reading'}
                </Button>
              ) : null}
              <Button icon={series.inLibrary ? 'heart-filled' : 'heart'} class={series.inLibrary ? 'is-accent' : ''} first={!resume} onClick={toggleLibrary}>
                {series.inLibrary ? 'In library' : 'Add to library'}
              </Button>
            </div>
          </div>
        </section>
        {series.description ? (
          <div class="series-about">
            <div ref={descRef} class={'series-desc' + (expanded ? ' is-open' : '')}>{series.description}</div>
            {clamped || expanded ? (
              <button type="button" class="more-toggle" data-f="" tabIndex={-1} aria-expanded={expanded ? 'true' : 'false'}
                onClick={() => setExpanded(!expanded)}>
                <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
                {expanded ? 'Show less' : 'Show more'}
              </button>
            ) : null}
          </div>
        ) : null}
        {series.genres.length ? (
          <div class="genres">
            {series.genres.map((g) => (
              <button type="button" class="chip chip-outline genre" key={g} data-f="" tabIndex={-1} title={'Search all sources for ' + g}
                onClick={() => nav.push({ name: 'search', query: g })}>{g}</button>
            ))}
          </div>
        ) : null}

        <div class="chapters-head">
          <h3 class="section-title chapters-title">{chapters ? all.length + ' chapters' : 'Chapters'}{refreshing ? <span class="spinner spinner-sm" /> : null}</h3>
          <div class="chapters-tools">
            {(['all', 'unread', 'bookmarked', 'downloaded'] as ChapterFilter[]).map((f) => (
              <Chip key={f} current={filter === f} onClick={() => setFilter(f)}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </Chip>
            ))}
            <Button class="btn-sm btn-ghost" icon="sort" onClick={() => setNewestFirst(!newestFirst)}>
              {newestFirst ? 'Newest' : 'Oldest'}
            </Button>
            {selected ? null : <Button class="btn-sm btn-ghost" icon="check-circle" onClick={() => setSelected([])}>Select</Button>}
          </div>
        </div>
        {!chapters ? <Spinner /> : shown.length === 0 ? <Message icon={all.length ? 'filter' : 'page'} text={all.length ? 'No chapters match.' : 'No chapters.'} /> : (
          <div class="list">
            {shown.map((c) => (
              <ChapterRow
                key={c.id}
                chapter={c}
                fk={'ch-' + c.id}
                downloading={!!queued[c.id] || isDownloading(chapterKey(c.id))}
                offline={offlineIndex.has(chapterKey(c.id))}
                selecting={!!selected}
                selected={sel.indexOf(c.id) >= 0}
                onToggle={() => setSelected(toggleSelected(sel, c.id))}
                onSelectStart={() => setSelected([c.id])}
                onOpen={() => open(c)}
                onMenu={() => setMenu(c)}
                onDownload={() => download([c.id])}
              />
            ))}
          </div>
        )}
      </div>

      {selected ? (
        <div class="select-bar" role="toolbar" aria-label="Selected chapters">
          <span class="select-count tnum">{info.count} selected</span>
          <Button class="btn-sm btn-icon btn-ghost" icon="close" label="Done selecting" onClick={() => setSelected(null)} />
          <Button class="btn-sm" icon="check-all" first onClick={() => setSelected(toggleAll(sel, shown.map((c) => c.id)))}>
            {shown.length > 0 && shown.every((c) => sel.indexOf(c.id) >= 0) ? 'None' : 'All'}
          </Button>
          <Button class="btn-sm" icon="check" disabled={!info.anyUnread} onClick={() => bulk((ids) => patch(ids, { isRead: true }))}>Read</Button>
          <Button class="btn-sm" icon="minus" disabled={!info.anyRead} onClick={() => bulk((ids) => patch(ids, { isRead: false }))}>Unread</Button>
          <Button class="btn-sm" icon="download" disabled={!info.anyDownloadable}
            onClick={() => bulk((ids) => download(all.filter((c) => ids.indexOf(c.id) >= 0 && !c.isDownloaded).map((c) => c.id)))}>Download</Button>
          <Button class="btn-sm btn-danger" icon="trash" disabled={!info.anyDownloaded}
            onClick={() => bulk((ids) => {
              const del = all.filter((c) => ids.indexOf(c.id) >= 0 && c.isDownloaded).map((c) => c.id)
              manga.deleteDownloads(del).then(() => { toast('Deleted ' + del.length + ' download' + (del.length > 1 ? 's' : '')); reloadChapters() }, (e) => toast(errorText(e)))
            })}>Delete</Button>
        </div>
      ) : null}

      {menu ? (
        <Sheet title={chapterLabel(menu)} onClose={() => setMenu(null)}>
          <div class="list list-menu">
            <Row first icon="check-circle" label="Select" sub="Act on several chapters"
              onClick={() => { setSelected([menu.id]); setMenu(null) }} />
            <Row icon="check" label={menu.isRead ? 'Mark as unread' : 'Mark as read'}
              onClick={() => { patch([menu.id], { isRead: !menu.isRead }); setMenu(null) }} />
            <Row icon={menu.isBookmarked ? 'bookmark-filled' : 'bookmark'} label={menu.isBookmarked ? 'Remove bookmark' : 'Bookmark'}
              onClick={() => { patch([menu.id], { isBookmarked: !menu.isBookmarked }); setMenu(null) }} />
            <Row icon="check-all" label="Mark previous as read"
              onClick={() => {
                const ids = all.filter((c) => c.sourceOrder < menu.sourceOrder && !c.isRead).map((c) => c.id)
                patch(ids, { isRead: true })
                setMenu(null)
              }} />
            {menu.isDownloaded
              ? <Row icon="trash" danger label="Delete download" onClick={() => {
                manga.deleteDownloads([menu.id]).then(reloadChapters, (e) => toast(errorText(e)))
                setMenu(null)
              }} />
              : <Row icon="download" label="Download to server" onClick={() => { download([menu.id]); setMenu(null) }} />}
            {offlineSupported() ? (offlineIndex.has(chapterKey(menu.id))
              ? <Row icon="trash" danger label="Remove offline copy" onClick={() => { removeOffline(chapterKey(menu.id)).then(undefined, (e) => toast(errorText(e))); setMenu(null) }} />
              : <Row icon="download" label="Download for offline" sub="Keep the pages on this device" onClick={() => { offlineDownload([menu]); setMenu(null) }} />) : null}
          </div>
        </Sheet>
      ) : null}

      {sheet === 'more' ? (
        <Sheet title={series.title} onClose={() => setSheet(null)}>
          <div class="list list-menu">
            <Row first icon="download" label="Download unread chapters" sub={unreadNotDownloaded.length + ' chapters'}
              onClick={() => { download(unreadNotDownloaded); setSheet(null) }} />
            {offlineSupported() ? [5, 10, 25].map((n) => (
              <Row key={n} icon="download" label={'Download next ' + n + ' unread for offline'}
                sub={nextUnread(all, offlineIndex, n).length + ' chapters to fetch'}
                onClick={() => { offlineDownload(nextUnread(all, offlineIndex, n)); setSheet(null) }} />
            )) : null}
            <Row icon="check" label="Mark all as read" onClick={() => { patch(all.filter((c) => !c.isRead).map((c) => c.id), { isRead: true }); setSheet(null) }} />
            <Row icon="minus" label="Mark all as unread" onClick={() => { patch(all.filter((c) => c.isRead).map((c) => c.id), { isRead: false }); setSheet(null) }} />
            {series.inLibrary ? <Row icon="library" label="Categories" onClick={() => setSheet('categories')} /> : null}
            <ModeRow seriesId={series.id} onClick={() => setSheet('mode')} />
            {series.url && !isTizen
              ? <Row icon="external-link" label="Open on the website" sub={series.url} subClass="no-liga" onClick={() => { window.open(series.url, '_blank'); setSheet(null) }} />

              : null}
          </div>
        </Sheet>
      ) : null}

      {sheet === 'mode' ? <ModeSheet seriesId={series.id} onBack={() => setSheet('more')} /> : null}

      {sheet === 'categories' ? (
        <CategorySheet series={series} onDone={(ids) => { setSeries(Object.assign({}, series, { categoryIds: ids })); setSheet(null) }}
          onClose={() => setSheet(null)} />
      ) : null}
    </ScreenFrame>
  )
}

/** The reading mode of this series; opens ModeSheet ("Default" follows Settings). */
function ModeRow(props: { seriesId: number; onClick: () => void }) {
  const { prefs } = useApp()
  const mode = loadSeriesMode(props.seriesId)
  return (
    <Row icon="layout" label="Reading mode"
      end={<span class="choice">{mode ? MODE_LABEL[mode] : 'Default (' + MODE_LABEL[prefs.defaultMode] + ')'}</span>}
      onClick={props.onClick} />
  )
}

function ModeSheet(props: { seriesId: number; onBack: () => void }) {
  const { prefs } = useApp()
  const [mode, setMode] = useState(() => loadSeriesMode(props.seriesId))
  const pick = (m: ReaderMode | null) => {
    saveSeriesMode(props.seriesId, m)
    setMode(m)
    props.onBack()
  }
  return (
    <Sheet title="Reading mode" sub="For this series only" onClose={props.onBack}>
      <Row first icon="layout" label={'Default (' + MODE_LABEL[prefs.defaultMode] + ')'} sub="Follows Settings"
        current={!mode} end={!mode ? <Icon name="check" /> : ''} onClick={() => pick(null)} />
      {READER_MODES.map((m) => (
        <Row key={m} label={MODE_LABEL[m]} current={mode === m} end={mode === m ? <Icon name="check" /> : ''} onClick={() => pick(m)} />
      ))}
    </Sheet>
  )
}

function CategorySheet(props: { series: Series; onDone: (ids: number[]) => void; onClose: () => void }) {
  const { manga, toast } = useApp()
  const cats = useAsync(() => manga.categories(), [manga])
  const [picked, setPicked] = useState<number[]>(props.series.categoryIds)
  const toggle = (c: Category) => setPicked(picked.indexOf(c.id) >= 0 ? picked.filter((x) => x !== c.id) : picked.concat([c.id]))
  const save = () => manga.setCategories(props.series.id, picked).then(() => props.onDone(picked), (e) => toast(errorText(e)))
  return (
    <Sheet title="Categories" onClose={props.onClose}>
      {cats.data ? (
        <div>
          {cats.data.filter((c) => !c.isDefault).map((c, i) => (
            <Row key={c.id} first={i === 0} label={c.name} end={<Toggle on={picked.indexOf(c.id) >= 0} />} onClick={() => toggle(c)} />
          ))}
          {!cats.data.some((c) => !c.isDefault) ? <p class="hint">No categories yet. Create them in Settings.</p> : null}
          <div class="toolbar"><Button primary onClick={save}>Save</Button></div>
        </div>
      ) : <Spinner />}
    </Sheet>
  )
}
