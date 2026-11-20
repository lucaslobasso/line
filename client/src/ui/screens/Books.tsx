// Books tab: the Line companion's ebooks (PDF / EPUB / CBZ / CBR) as covers. Opening one goes
// to the `book` route (src/books/BookScreen.tsx), where the format-specific readers plug in.

import { useState } from 'preact/hooks'
import type { Book, BookSort } from '../../api/types'
import { useApp } from '../app'
import { Button, ChipTabs, CoverGrid, Header, Loader, Message, TextField, useAsync } from '../components'

export function BooksScreen() {
  const { companion, nav, companionOk, profile } = useApp()
  const [sort, setSort] = useState<BookSort>('recent')
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const books = useAsync(() => (companionOk ? companion.books({ sort, q: submitted }) : Promise.resolve([] as Book[])),
    [companion, sort, submitted, companionOk, profile])

  if (!companionOk) {
    return (
      <div class="tab-screen">
        <Header title="Books" />
        <Message text="Books need the Line server; it did not answer (manga still works through the proxy)." />
      </div>
    )
  }
  return (
    <div class="tab-screen">
      <Header title="Books">
        <Button class="btn-icon btn-ghost" icon="refresh" label="Rescan" onClick={() => companion.rescan().then(books.reload, books.reload)} />
      </Header>
      <div class="toolbar">
        <TextField value={query} onInput={setQuery} onSubmit={() => setSubmitted(query)} placeholder="Search books" icon="search" type="search" first />
      </div>
      <ChipTabs
        items={[{ id: 'recent' as BookSort, label: 'Recent' }, { id: 'added' as BookSort, label: 'Added' }, { id: 'title' as BookSort, label: 'Title' }]}
        current={sort}
        onSelect={setSort}
      />
      <div class="page" data-vscroll="">
        <Loader state={books}>
          {(list) => list.length === 0
            ? <Message text="No books yet. Put PDF, EPUB, CBZ or CBR files in the server's books folder." />
            : (
              <CoverGrid>
                {list.map((b) => <BookCard key={b.id} book={b} onSelect={() => nav.push({ name: 'book', id: b.id })} />)}
              </CoverGrid>
            )}
        </Loader>
      </div>
    </div>
  )
}

export function BookCard(props: { book: Book; onSelect: () => void }) {
  const { companion } = useApp()
  const b = props.book
  const [bad, setBad] = useState(!b.hasCover)
  const pct = b.progress && !b.progress.finished ? Math.round(b.progress.percent * 100) : 0
  return (
    <div class="card" data-f="" tabIndex={-1} onClick={props.onSelect}>
      <div class="cover">
        {!bad
          ? <img class="cover-img" src={companion.bookCoverUrl(b.id)} alt="" loading="lazy" onError={() => setBad(true)} />
          : <div class="cover-fallback">{b.title}</div>}
        {pct ? <div class="cover-progress"><div style={{ width: pct + '%' }} /></div> : null}
      </div>
      <div class="card-badges">
        <span class="badge badge-format">{b.format.toUpperCase()}</span>
        {b.progress && b.progress.finished ? <span class="badge badge-lib">Read</span> : null}
      </div>
      <div class="card-title">{b.title}</div>
    </div>
  )
}
