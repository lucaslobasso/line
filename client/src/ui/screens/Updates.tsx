// Updates: newest chapters of library series, grouped by day, and "Update library". A page on
// top of the Manga tab (its Updates button), so it has a back button.

import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { ChapterWithSeries, LibraryUpdateProgress } from '../../api/types'
import { ScreenFrame, useApp } from '../app'
import { useSyncedState } from '../synced-state'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import {
  Button, ChipTabs, Header, Loader, Message, Row, Sheet, chapterLabel, errorText, relativeDate, useAsync, useReactivated,
} from '../components'
import { ChapterItem } from './items'
import { EMPTY_UPDATES, clearUpdates, removeUpdate, sanitizeUpdates, visibleUpdates } from './list-hide'
import type { UpdatesFilter, UpdatesHidden } from './list-hide'

export const HIDDEN_KEY = 'updates.hidden'

const PAGE = 120

export function UpdatesScreen(props: { active: boolean }) {
  const { manga, nav, toast } = useApp()
  const list = useAsync(() => manga.updates(PAGE), [manga])
  // Coming back to it (from the reader or a series), show the new read state.
  useReactivated(props.active, list.reload)
  const [progress, setProgress] = useState<LibraryUpdateProgress | null>(null)
  const [menu, setMenu] = useState<ChapterWithSeries | null>(null)
  const [filter, setFilter] = useState<UpdatesFilter>('all')
  const [hidden, setHidden] = useSyncedState<UpdatesHidden>(HIDDEN_KEY, sanitizeUpdates, EMPTY_UPDATES, props.active)
  /** Chapters in the server's download queue (waiting or downloading), for the Downloads button. */
  const [queued, setQueued] = useState(0)
  const loadQueued = () => {
    return manga.downloadQueue().then(
      (q) => setQueued(q.filter((d) => d.state === 'queued' || d.state === 'downloading').length),
      () => undefined,
    )
  }
  useEffect(() => { loadQueued() }, [manga])
  useReactivated(props.active, () => { loadQueued() })
  const timer = useRef(0)
  const page = useRef<HTMLDivElement>(null)
  /** An update was just asked for: an idle answer with no jobs means Suwayomi skipped everything. */
  const requested = useRef(false)

  const poll = () => {
    manga.libraryUpdateProgress().then((p) => {
      setProgress(p)
      if (p.running) timer.current = window.setTimeout(poll, 1500)
      else {
        list.reload()
        if (p.total) toast('Library updated')
        else if (requested.current) toast('Nothing to update (Suwayomi skips some series, see its library update settings)')
        requested.current = false
      }
    }, () => setProgress(null))
  }
  useEffect(() => {
    poll()
    return () => window.clearTimeout(timer.current)
  }, [manga])

  const update = () => {
    manga.updateLibrary().then(() => {
      window.clearTimeout(timer.current)
      setProgress({ running: true, finished: 0, total: 0 })
      requested.current = true
      timer.current = window.setTimeout(poll, 800)
    }, (e) => toast(errorText(e)))
  }

  const setRead = (it: ChapterWithSeries, read: boolean) => {
    manga.updateChapters([it.chapter.id], { isRead: read }).then(list.reload, (e) => toast(errorText(e)))
  }

  const all = list.data || []
  const shown = visibleUpdates(all, hidden, filter)
  const clearedCount = all.length - visibleUpdates(all, hidden, 'all').length
  const clear = () => {
    setHidden(clearUpdates(all, hidden))
    toast('Updates cleared')
  }

  const running = progress && progress.running
  usePullRefresh(page, () => Promise.all([list.reload(), loadQueued()]).then(() => undefined), { enabled: props.active && !menu })
  return (
    <ScreenFrame active={props.active}>
      <Header back title="Updates" subtitle={running ? 'Updating ' + progress!.finished + ' / ' + (progress!.total || '…') : undefined}>
        <Button class="btn-sm" icon="refresh" first onClick={update} disabled={!!running}>
          {running ? 'Updating…' : 'Update library'}
        </Button>
        <Button class="btn-sm btn-collapse" icon="download" label={queued ? 'Downloads (' + queued + ')' : 'Downloads'} onClick={() => nav.push({ name: 'downloads' })}>
          {queued ? 'Downloads (' + queued + ')' : 'Downloads'}
        </Button>
        <Button class="btn-sm btn-collapse" icon="check-all" label="Clear" disabled={!shown.length} onClick={clear}>Clear</Button>
      </Header>
      {running && progress!.total ? (
        <div class="progress page-progress"><div class="progress-fill" style={{ width: (100 * progress!.finished) / progress!.total + '%' }} /></div>
      ) : null}
      {all.length ? (
        <ChipTabs
          fkPrefix="uf-"
          current={filter}
          onSelect={setFilter}
          items={[{ id: 'all', label: 'All' }, { id: 'unread', label: 'Unread' }, { id: 'downloaded', label: 'Downloaded' }]}
        />
      ) : null}
      <div class="page" data-vscroll="" ref={page}>
        <Loader state={list}>
          {() => all.length === 0
            ? <Message icon="updates" title="No updates yet" text="Add series to your library, then update it." />
            : shown.length === 0
              ? (
                <Message icon="updates" title={clearedCount && filter === 'all' ? 'All cleared' : 'Nothing matches'}
                  text={clearedCount && filter === 'all' ? 'New chapters will show up here after the next library update.' : 'No updates match this filter.'}>
                  {clearedCount ? <Button onClick={() => setHidden({ before: 0, ids: [] })} icon="undo">Show cleared updates</Button> : null}
                  {filter !== 'all' ? <Button onClick={() => setFilter('all')}>Show all</Button> : null}
                </Message>
              )
            : <GroupedByDay items={shown} dateOf={(it) => it.chapter.fetchedAt || it.chapter.uploadDate} render={(it) => (
              <ChapterItem
                key={it.chapter.id}
                item={it}
                onOpen={() => nav.push({ name: 'reader', seriesId: it.series.id, chapterId: it.chapter.id })}
                onMenu={() => setMenu(it)}
                onDownload={() => manga.download([it.chapter.id]).then(() => { toast('Queued for download on the server'); loadQueued() }, (e) => toast(errorText(e)))}
              />
            )} />}
        </Loader>
      </div>
      {menu ? (
        <Sheet title={chapterLabel(menu.chapter)} onClose={() => setMenu(null)}>
          <div class="list list-menu">
            <Row first label={menu.chapter.isRead ? 'Mark as unread' : 'Mark as read'} icon="check"
              onClick={() => { setRead(menu, !menu.chapter.isRead); setMenu(null) }} />
            {!menu.chapter.isDownloaded ? (
              <Row label="Download to the server" icon="download"
                onClick={() => { const m = menu; setMenu(null); manga.download([m.chapter.id]).then(() => { toast('Queued for download on the server'); loadQueued() }, (e) => toast(errorText(e))) }} />
            ) : null}
            <Row label="Remove from this list" icon="close"
              onClick={() => { setHidden(removeUpdate(hidden, menu.chapter.id)); setMenu(null) }} />
            <Row label={'Open ' + menu.series.title} icon="library"
              onClick={() => { setMenu(null); nav.push({ name: 'series', id: menu.series.id }) }} />
          </div>
        </Sheet>
      ) : null}
    </ScreenFrame>
  )
}

/** A list with a date heading before each day's entries (input newest first). */
export function GroupedByDay<T>(props: { items: T[]; dateOf: (it: T) => number; render: (it: T) => ComponentChildren }) {
  const out: ComponentChildren[] = []
  let last = ''
  props.items.forEach((it, i) => {
    const label = relativeDate(props.dateOf(it)) || 'Earlier'
    if (label !== last) {
      out.push(<h3 class="list-day" key={'d' + i}>{label}</h3>)
      last = label
    }
    out.push(props.render(it))
  })
  return <div class="list">{out}</div>
}
