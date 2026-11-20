// The `book` route: loads the book (from the server, or from the offline index when the server
// cannot be reached) and mounts the reader for its format. The readers are separate chunks, so
// pdf.js and epub.js are only fetched when a book of that kind is opened.

import type { ComponentType } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { Book } from '../api/types'
import { bookKey } from '../offline/index-store'
import { offlineIndex } from '../offline/sync'
import { ScreenFrame, useApp } from '../ui/app'
import { Button, Header, Loader, Message, Spinner, errorText, useAsync } from '../ui/components'

interface ReaderProps {
  active: boolean
  book: Book
}

type ReaderModule = { default: ComponentType<ReaderProps> }

function LazyReader(props: { load: () => Promise<ReaderModule>; active: boolean; book: Book }) {
  const [mod, setMod] = useState<ReaderModule | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    props.load().then((m) => { if (live) setMod(m) }, (e) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [props.book.id])
  const { nav } = useApp()
  if (error) {
    return (
      <Message text={'Could not load the reader: ' + error}>
        <Button first onClick={() => nav.back()}>Back</Button>
      </Message>
    )
  }
  if (!mod) return <Spinner />
  const Reader = mod.default
  return <Reader active={props.active} book={props.book} />
}

export function BookScreen(props: { active: boolean; id: string }) {
  const { companion, nav } = useApp()
  const book = useAsync(() => companion.book(props.id).then(undefined, (e) => {
    // Offline: a downloaded book carries its own metadata.
    const saved = offlineIndex.get(bookKey(props.id))
    if (saved && saved.book) return saved.book
    throw e
  }), [companion, props.id])

  return (
    <ScreenFrame active={props.active} class="reader">
      {!book.data ? <Header back title={book.error ? 'Book' : ''} /> : null}
      {!book.data ? (
        <Loader state={book}>{() => null}</Loader>
      ) : (
        <Reader active={props.active} book={book.data} onBack={() => nav.back()} />
      )}
    </ScreenFrame>
  )
}

function Reader(props: { active: boolean; book: Book; onBack: () => void }) {
  const b = props.book
  switch (b.format) {
    case 'pdf':
      // pdf.js needs a modern engine; it is not part of the Tizen 5.0 (Chromium 63) bundle.
      if (__TIZEN__) {
        return (
          <Message text="PDF books open on the tablet and in the Windows app. This TV's browser engine is too old for the PDF reader.">
            <Button first onClick={props.onBack}>Back</Button>
          </Message>
        )
      }
      return <LazyReader key={b.id} load={() => import('./PdfReader')} active={props.active} book={b} />
    case 'epub':
      return <LazyReader key={b.id} load={() => import('./EpubReader')} active={props.active} book={b} />
    default:
      return <LazyReader key={b.id} load={() => import('./ComicReader')} active={props.active} book={b} />
  }
}
