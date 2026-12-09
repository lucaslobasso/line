// Home tab: rows of what to read next, from data Line already loads (no new server calls).
// "New chapters" first (series with unread new chapters; hidden when none), "Continue reading" (manga in
// progress from History, then books in progress) and "Bookshelf" (library manga + books). Row
// picking lives in home-rows.ts; each row links to its full page (Updates, History, Manga tab).

import type { ComponentChildren } from 'preact'
import { useRef } from 'preact/hooks'
import type { Book, HistoryItem } from '../../api/types'
import { useApp } from '../app'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import { Button, Cover, Header, Message, Spinner, chapterLabel, useAsync, useFirstFocus, useReactivated } from '../components'
import { booksInProgress, chapterProgress, continueReading, bookshelf, recentUpdates, updateBadge } from '../home-rows'
import { BookCard } from './Books'
import { HIDDEN_KEY as HISTORY_HIDDEN_KEY, resumeHistory } from './History'
import { useSyncedState } from '../synced-state'
import { EMPTY_HISTORY, EMPTY_UPDATES, sanitizeHistory, sanitizeUpdates, visibleHistory, visibleUpdates } from './list-hide'
import type { HistoryHidden, UpdatesHidden } from './list-hide'
import { HIDDEN_KEY as UPDATES_HIDDEN_KEY } from './Updates'

export function HomeScreen(props: { active: boolean }) {
  const { manga, companion, companionOk, booksEnabled, profile, nav, toast } = useApp()
  const [historyHidden] = useSyncedState<HistoryHidden>(HISTORY_HIDDEN_KEY, sanitizeHistory, EMPTY_HISTORY, props.active)
  const [updatesHidden] = useSyncedState<UpdatesHidden>(UPDATES_HIDDEN_KEY, sanitizeUpdates, EMPTY_UPDATES, props.active)
  const books = companionOk && booksEnabled
  const history = useAsync(() => manga.history(40), [manga])
  const updates = useAsync(() => manga.updates(60), [manga])
  const recent = useAsync(() => (books ? companion.books({ sort: 'recent' }) : Promise.resolve([] as Book[])), [companion, books, profile])
  const library = useAsync(() => manga.library(), [manga])
  // The tab stays mounted: back from a reader or another tab, refresh the rows in place.
  const reloadAll = () => Promise.all([history.reload(), updates.reload(), recent.reload(), library.reload()]).then(() => undefined)
  useReactivated(props.active, reloadAll)
  const page = useRef<HTMLDivElement>(null)
  usePullRefresh(page, reloadAll, { enabled: props.active })

  // Not what Remove / Clear all hid on History (same list as the History page).
  const reading = continueReading(visibleHistory(history.data || [], historyHidden, ''))
  const readingBooks = booksInProgress(recent.data || [])
  // Not what Clear / Remove hid on Updates (same list as the Updates page).
  const newest = recentUpdates(visibleUpdates(updates.data || [], updatesHidden, 'all'))
  const shelf = bookshelf(library.data || [], recent.data || [])
  const loading = history.loading && !history.data
  const ready = !!history.data || !!history.error
  useFirstFocus(ready && !loading, props.active)
  const empty = ready && !reading.length && !readingBooks.length && !newest.length && !shelf.length

  let firstDone = false
  const first = () => {
    if (firstDone) return false
    firstDone = true
    return true
  }
  return (
    <div class="tab-screen">
      <Header title="Home" />
      <div class="page home" data-vscroll="" ref={page}>
        {loading ? <Spinner /> : null}
        {empty ? (
          <Message icon="home" title="Nothing to continue yet" text="Add series from Search, then read a chapter: it shows up here, with new chapters.">
            <Button primary first icon="search" onClick={() => nav.tab('search')}>Search sources</Button>
          </Message>
        ) : null}
        {newest.length ? (
          <Shelf title="New chapters" link="Updates" onLink={() => nav.push({ name: 'updates' })}>
            {newest.map((u) => (
              <MangaCard key={u.item.chapter.id} title={u.item.series.title} path={u.item.series.coverPath} first={first()}
                sub={chapterLabel(u.item.chapter)} badge={updateBadge(u.count)}
                onOpen={() => nav.push({ name: 'reader', seriesId: u.open.series.id, chapterId: u.open.chapter.id, keepPlace: u.open.chapter.isRead })} />
            ))}
          </Shelf>
        ) : null}
        {reading.length || readingBooks.length ? (
          <Shelf title="Continue reading" link="History" onLink={() => nav.push({ name: 'history' })}>
            {reading.map((it) => (
              <ResumeCard key={'m' + it.series.id} item={it} first={first()} onOpen={() => resumeHistory(manga, nav, toast, it)} />
            ))}
            {readingBooks.map((b) => (
              <BookCard key={'b' + b.id} book={b} onSelect={() => nav.push({ name: 'book', id: b.id })} />
            ))}
          </Shelf>
        ) : null}
        {shelf.length ? (
          <Shelf title="Bookshelf" link="Library" onLink={() => nav.tab('manga')}>
            {shelf.map((e) => e.kind === 'manga' ? (
              <MangaCard key={'m' + e.series.id} title={e.series.title} path={e.series.coverPath} first={first()}
                sub={e.series.unreadCount ? e.series.unreadCount + ' unread' : 'Caught up'}
                onOpen={() => nav.push({ name: 'series', id: e.series.id })} />
            ) : (
              <BookCard key={'b' + e.book.id} book={e.book} onSelect={() => nav.push({ name: 'bookDetail', id: e.book.id })} />
            ))}
          </Shelf>
        ) : null}
      </div>
    </div>
  )
}

/** A row: its title (every row the same) and a link button to the full page. */
function Shelf(props: { title: string; link: string; onLink: () => void; children: ComponentChildren }) {
  return (
    <section class="shelf">
      <div class="shelf-head">
        <h2 class="shelf-title">{props.title}</h2>
        <Button class="btn-sm btn-secondary" label={'All ' + props.link.toLowerCase()} onClick={props.onLink}>{props.link}</Button>
      </div>
      <div class="shelf-row" data-hscroll="">{props.children}</div>
    </section>
  )
}

/** A series in progress: cover, progress through the chapter, the chapter to continue. */
function ResumeCard(props: { item: HistoryItem; first: boolean; onOpen: () => void }) {
  const it = props.item
  const pct = Math.round(chapterProgress(it) * 100)
  return (
    <MangaCard title={it.series.title} path={it.series.coverPath} first={props.first} pct={pct}
      sub={(it.chapter.isRead ? 'Next after ' : '') + chapterLabel(it.chapter)}
      badge={it.series.unreadCount ? String(it.series.unreadCount) : undefined} onOpen={props.onOpen} />
  )
}

function MangaCard(props: { title: string; path: string; sub: string; badge?: string; pct?: number; first: boolean; onOpen: () => void }) {
  return (
    <div class="card" data-f="" data-f-first={props.first ? '' : undefined} tabIndex={-1} onClick={props.onOpen}>
      <Cover path={props.path} title={props.title}>
        {props.pct ? <div class="card-shade" /> : null}
        {props.pct ? <div class="progress card-progress"><div class="progress-fill" style={{ width: props.pct + '%' }} /></div> : null}
        {props.badge ? <div class="card-badges"><span class="badge badge-paper" title="Unread">{props.badge}</span></div> : null}
      </Cover>
      <div class="card-meta">
        <div class="card-title">{props.title}</div>
        <div class="card-sub">{props.sub}</div>
      </div>
    </div>
  )
}
