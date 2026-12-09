// Book detail: cover, title, format / size / pages, reading progress, a Read / Continue button that
// opens the `book` reader route, and the book actions (offline copy, mark read / unread).
// Loads from the server, or from the offline index when the server cannot be reached.

import { useState } from 'preact/hooks'
import type { Book } from '../../api/types'
import { downloadBook, isDownloading, offlineSupported, removeOffline } from '../../offline/downloads'
import { useOffline } from '../../offline/hooks'
import { bookKey, formatBytes } from '../../offline/index-store'
import { offlineIndex } from '../../offline/sync'
import { ScreenFrame, useApp } from '../app'
import { readState } from './book-detail-state'
import { Button, Header, Loader, Row, Sheet, errorText, joinDot, useAsync, useFirstFocus, useReactivated } from '../components'

const FORMAT_LABEL: { [k: string]: string } = { pdf: 'PDF', epub: 'EPUB', cbz: 'CBZ', cbr: 'CBR' }

export function BookDetailScreen(props: { active: boolean; id: string }) {
  const { companion, nav, toast } = useApp()
  const [sheet, setSheet] = useState(false)
  useOffline()
  const book = useAsync(() => companion.book(props.id).then(undefined, (e) => {
    const saved = offlineIndex.get(bookKey(props.id))
    if (saved && saved.book) return saved.book
    throw e
  }), [companion, props.id])
  // Back from the reader: progress moved on.
  useReactivated(props.active, () => { book.reload() })
  useFirstFocus(!!book.data, props.active)

  if (!book.data) {
    return (
      <ScreenFrame active={props.active}>
        <Header back title={book.error ? 'Book' : ''} />
        <Loader state={book}>{() => null}</Loader>
      </ScreenFrame>
    )
  }
  const b = book.data
  const st = readState(b)
  const key = bookKey(b.id)
  const stored = offlineIndex.has(key)
  const busy = isDownloading(key)
  const read = () => nav.push({ name: 'book', id: b.id })
  const setFinished = (finished: boolean) => {
    const p = b.progress
    companion.putProgress(b.id, { locator: p ? p.locator : '', percent: finished ? 1 : 0, finished }).then(
      () => { toast(finished ? 'Marked as read' : 'Marked as unread'); book.reload() },
      (e) => toast(errorText(e)),
    )
  }
  const offline = () => {
    toast('Downloading ' + b.title)
    downloadBook(companion, b).then(() => toast('Available offline: ' + b.title), (e) => toast('Download failed: ' + errorText(e)))
  }
  return (
    <ScreenFrame active={props.active}>
      <Header back title={b.title}>
        <Button class="btn-icon btn-ghost" icon="more-vertical" label="More" onClick={() => setSheet(true)} />
      </Header>
      <div class="page series-page" data-vscroll="">
        <section class="series-hero">
          <div class="series-cover">
            <BookCover book={b} />
          </div>
          <div class="series-info">
            <h2 class="series-title no-liga">{b.title}</h2>
            <div class="series-meta">{joinDot([FORMAT_LABEL[b.format] || b.format.toUpperCase(), formatBytes(b.sizeBytes), b.pageCount ? b.pageCount + ' pages' : null])}</div>
            {b.folder ? <div class="series-meta no-liga">{b.folder}</div> : null}
            <div class="series-meta">
              {joinDot([st.finished ? 'Finished' : b.progress ? st.pct + '% read' : 'Not started', b.progress ? 'Last read ' + dateText(b.progress.updatedAt) : null, stored ? 'Offline' : busy ? 'Downloading' : null])}
            </div>
            {b.progress && !st.finished ? <div class="progress book-progress"><div class="progress-fill" style={{ width: st.pct + '%' }} /></div> : null}
            <div class="series-actions">
              <Button primary first icon="play" onClick={read}>{st.label}</Button>
              <Button icon={b.progress && b.progress.finished ? 'minus' : 'check'} onClick={() => setFinished(!(b.progress && b.progress.finished))}>
                {b.progress && b.progress.finished ? 'Mark unread' : 'Mark read'}
              </Button>
              {offlineSupported() ? (stored
                ? <Button icon="trash" class="btn-danger" onClick={() => removeOffline(key).then(undefined, (e) => toast(errorText(e)))}>Remove download</Button>
                : <Button icon="download" disabled={busy} onClick={offline}>{busy ? 'Downloading' : 'Download'}</Button>) : null}
            </div>
          </div>
        </section>
      </div>
      {sheet ? (
        <Sheet title={b.title} onClose={() => setSheet(false)}>
          <div class="list list-menu">
            <Row first icon="check" label={b.progress && b.progress.finished ? 'Mark as unread' : 'Mark as read'}
              onClick={() => { setSheet(false); setFinished(!(b.progress && b.progress.finished)) }} />
            {offlineSupported() ? (stored
              ? <Row icon="trash" danger label="Remove offline copy" onClick={() => { setSheet(false); removeOffline(key).then(undefined, (e) => toast(errorText(e))) }} />
              : <Row icon="download" label="Download for offline" sub={b.format === 'cbz' || b.format === 'cbr' ? 'Every page' : 'The whole file'}
                onClick={() => { setSheet(false); offline() }} />) : null}
          </div>
        </Sheet>
      ) : null}
    </ScreenFrame>
  )
}

function dateText(iso: string): string {
  const d = new Date(iso)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function BookCover(props: { book: Book }) {
  const { companion } = useApp()
  const b = props.book
  const [bad, setBad] = useState(!b.hasCover)
  return (
    <div class="card-box card-box-poster">
      {!bad
        ? <img class="card-img" src={companion.bookCoverUrl(b.id)} alt="" onError={() => setBad(true)} />
        : <div class="card-fallback no-liga">{b.title}</div>}
    </div>
  )
}
