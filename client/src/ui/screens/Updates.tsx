// Updates: newest chapters of library series, grouped by day, and "Update library".

import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import type { ChapterWithSeries, LibraryUpdateProgress } from '../../api/types'
import { useApp } from '../app'
import {
  Button, Header, Loader, Message, Row, Sheet, chapterLabel, errorText, relativeDate, useAsync, useReactivated,
} from '../components'
import { ChapterItem } from './items'

const PAGE = 120

export function UpdatesScreen(props: { active: boolean }) {
  const { manga, nav, toast } = useApp()
  const list = useAsync(() => manga.updates(PAGE), [manga])
  // The tab stays mounted: coming back to it (or from the reader), show the new read state.
  useReactivated(props.active, list.reload)
  const [progress, setProgress] = useState<LibraryUpdateProgress | null>(null)
  const [menu, setMenu] = useState<ChapterWithSeries | null>(null)
  const timer = useRef(0)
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

  const running = progress && progress.running
  return (
    <div class="tab-screen">
      <Header title="Updates" subtitle={running ? 'Updating ' + progress!.finished + ' / ' + (progress!.total || '…') : undefined}>
        <Button class="btn-sm" icon="refresh" first onClick={update} disabled={!!running}>
          {running ? 'Updating…' : 'Update library'}
        </Button>
      </Header>
      {running && progress!.total ? (
        <div class="progress page-progress"><div class="progress-fill" style={{ width: (100 * progress!.finished) / progress!.total + '%' }} /></div>
      ) : null}
      <div class="page" data-vscroll="">
        <Loader state={list}>
          {(items) => items.length === 0
            ? <Message icon="updates" title="No updates yet" text="Add series to your library, then update it." />

            : <GroupedByDay items={items} dateOf={(it) => it.chapter.fetchedAt || it.chapter.uploadDate} render={(it) => (
              <ChapterItem
                key={it.chapter.id}
                item={it}
                onOpen={() => nav.push({ name: 'reader', seriesId: it.series.id, chapterId: it.chapter.id })}
                onMenu={() => setMenu(it)}
                onDownload={() => manga.download([it.chapter.id]).then(() => toast('Queued for download on the server'), (e) => toast(errorText(e)))}
              />
            )} />}
        </Loader>
      </div>
      {menu ? (
        <Sheet title={chapterLabel(menu.chapter)} onClose={() => setMenu(null)}>
          <Row first label={menu.chapter.isRead ? 'Mark as unread' : 'Mark as read'} icon="check"
            onClick={() => { setRead(menu, !menu.chapter.isRead); setMenu(null) }} />
          <Row label={'Open ' + menu.series.title} icon="library"
            onClick={() => { setMenu(null); nav.push({ name: 'series', id: menu.series.id }) }} />
        </Sheet>
      ) : null}
    </div>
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
