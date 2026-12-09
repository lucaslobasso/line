// Books tab: the Line companion's ebooks (PDF / EPUB / CBZ / CBR) as covers with progress bars.
// Opening one goes to the `book` route (src/books/BookScreen.tsx). Upload adds a file to the
// server's books folder; long-press / Tools / the red key opens "Download for offline".

import { useRef, useState } from 'preact/hooks'
import type { Book, BookSort } from '../../api/types'
import { downloadBook, isDownloading, offlineSupported, removeOffline } from '../../offline/downloads'
import { useOffline } from '../../offline/hooks'
import { bookKey } from '../../offline/index-store'
import { offlineIndex } from '../../offline/sync'
import { isTizen } from '../../platform'
import { useApp } from '../app'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import {
  Button, ChipTabs, CoverGrid, Header, Loader, Message, Row, Sheet, TextField, errorText, useAsync, useMenuEvent, useReactivated,
} from '../components'

export function BooksScreen(props: { active?: boolean }) {
  const { companion, nav, companionOk, profile, toast } = useApp()
  const [sort, setSort] = useState<BookSort>('recent')
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [menu, setMenu] = useState<Book | null>(null)
  const [uploading, setUploading] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  useOffline()
  const books = useAsync(() => (companionOk ? companion.books({ sort, q: submitted }) : Promise.resolve([] as Book[])),
    [companion, sort, submitted, companionOk, profile])
  // Back from a reader: progress bars and covers moved on.
  useReactivated(props.active !== false, () => { if (companionOk) books.reload() })

  const page = useRef<HTMLDivElement>(null)
  usePullRefresh(page, () => (companionOk ? companion.rescan().then(books.reload, books.reload) : Promise.resolve()),
    { enabled: props.active !== false && !menu })

  const upload = (files: FileList | null) => {
    if (!files || !files.length) return
    setUploading(true)
    const list: File[] = []
    for (let i = 0; i < files.length; i++) list.push(files[i])
    list.reduce((p, f) => p.then(() => companion.upload(f).then(
      () => { toast('Uploaded ' + f.name) },
      (e) => { toast(f.name + ': ' + errorText(e)) },
    )), Promise.resolve()).then(() => {
      setUploading(false)
      if (picker.current) picker.current.value = ''
      books.reload()
    })
  }

  if (!companionOk) {
    return (
      <div class="tab-screen">
        <Header title="Books" />
        <Message icon="offline" text="Books need the Line server; it did not answer (manga still works through the proxy)." />
        {offlineIndex.books().length
          ? <Message text="Downloaded books are listed under Settings > Offline." />
          : null}
      </div>
    )
  }
  return (
    <div class="tab-screen">
      <Header title="Books">
        {!isTizen ? (
          <Button class="btn-icon btn-ghost" icon="upload" label="Upload a book" disabled={uploading} onClick={() => { if (picker.current) picker.current.click() }} />
        ) : null}
        <Button class="btn-icon btn-ghost" icon="refresh" label="Rescan" onClick={() => companion.rescan().then(books.reload, books.reload)} />
      </Header>
      <input ref={picker} type="file" accept=".pdf,.epub,.cbz,.cbr" multiple hidden onChange={(e) => upload((e.currentTarget as HTMLInputElement).files)} />
      <div class="toolbar">
        <TextField value={query} onInput={setQuery} onSubmit={() => setSubmitted(query)} placeholder="Search books" icon="search" type="search" first />
      </div>
      <ChipTabs
        items={[{ id: 'recent' as BookSort, label: 'Recent' }, { id: 'added' as BookSort, label: 'Added' }, { id: 'title' as BookSort, label: 'Title' }]}
        current={sort}
        onSelect={setSort}
      />
      <div class="page" data-vscroll="" ref={page}>
        <Loader state={books}>
          {(list) => list.length === 0
            ? submitted
              ? <Message icon="search" text={'No books match "' + submitted + '".'} />
              : sort === 'recent'
                // Recent lists only books with progress on this profile: a new profile starts here empty.
                ? <Message icon="book-open" text="Nothing read yet on this profile.">
                  <Button first onClick={() => setSort('title')}>All books</Button>
                </Message>
                : <Message icon="book" title="No books yet" text="Upload PDF, EPUB, CBZ or CBR files, or put them in the server's books folder." />
            : (
              <CoverGrid>
                {list.map((b) => <BookCard key={b.id + (b.hasCover ? ':c' : '')} book={b} onSelect={() => nav.push({ name: 'bookDetail', id: b.id })} onMenu={() => setMenu(b)} />)}
              </CoverGrid>
            )}
        </Loader>
      </div>
      {menu ? <BookSheet book={menu} onClose={() => setMenu(null)} /> : null}
    </div>
  )
}

/** Download for offline / remove the offline copy of one book. */
function BookSheet(props: { book: Book; onClose: () => void }) {
  const { companion, toast, nav } = useApp()
  const b = props.book
  const key = bookKey(b.id)
  const stored = offlineIndex.has(key)
  return (
    <Sheet title={b.title} onClose={props.onClose}>
      <div class="list list-menu">
        <Row first icon="book-open" label="Read" onClick={() => { props.onClose(); nav.push({ name: 'book', id: b.id }) }} />
        <Row icon="info" label="Details" onClick={() => { props.onClose(); nav.push({ name: 'bookDetail', id: b.id }) }} />

        {!offlineSupported() ? <p class="hint">Offline storage needs a secure page (https or localhost).</p> : stored
          ? <Row icon="trash" danger label="Remove offline copy" onClick={() => { props.onClose(); removeOffline(key).then(undefined, (e) => toast(errorText(e))) }} />
          : <Row icon="download" label="Download for offline" sub={b.format === 'cbz' || b.format === 'cbr' ? 'Every page' : 'The whole file'}
            onClick={() => {
              props.onClose()
              toast('Downloading ' + b.title)
              downloadBook(companion, b).then(() => toast('Available offline: ' + b.title), (e) => toast('Download failed: ' + errorText(e)))
            }} />}
      </div>
    </Sheet>
  )
}

export function BookCard(props: { book: Book; onSelect: () => void; onMenu?: () => void }) {
  const { companion } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  useMenuEvent(ref, props.onMenu)
  const b = props.book
  const [bad, setBad] = useState(!b.hasCover)
  const pct = b.progress && !b.progress.finished ? Math.round(b.progress.percent * 100) : 0
  const stored = offlineIndex.has(bookKey(b.id))
  const busy = isDownloading(bookKey(b.id))
  return (
    <div ref={ref} class="card" data-f="" data-menu={props.onMenu ? '' : undefined} tabIndex={-1} onClick={props.onSelect}>
      <div class="card-box card-box-poster">
        {!bad
          ? <img class="card-img" src={companion.bookCoverUrl(b.id)} alt="" loading="lazy" onError={() => setBad(true)} />
          : <div class="card-fallback no-liga">{b.title}</div>}
        {pct ? <div class="card-shade" /> : null}
        {pct ? <div class="progress card-progress"><div class="progress-fill" style={{ width: pct + '%' }} /></div> : null}
        <div class="card-badges">
          {b.progress && b.progress.finished ? <span class="badge badge-scrim">Read</span> : null}
          {stored ? <span class="badge badge-dl">Offline</span> : busy ? <span class="badge badge-scrim">Downloading</span> : null}
        </div>
      </div>
      <div class="card-meta"><div class="card-title clamp-2 no-liga">{b.title}</div></div>
    </div>
  )
}
