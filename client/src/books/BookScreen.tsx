// EXTENSION POINT for the ebook readers.
//
// The `book` route lands here (ui/app.tsx). Replace the placeholder body with a switch on
// `book.format` that mounts the real readers, e.g. src/books/PdfReader.tsx (pdf.js LEGACY
// build for Chromium 63), EpubReader.tsx (epub.js, CFI locators) and ComicReader.tsx (CBZ/CBR
// pages from CompanionApi.bookPageUrl). The comic reader can reuse the manga reader's pure
// paging module (src/reader/paging.ts: spreads, tap zones, swipes, zoom, ProgressSaver).
//
// Available from useApp(): `shelf` (CompanionApi: book(), bookFileUrl(), bookPages(),
// bookPageUrl(), putProgress(), putCover()), `prefs` (reader defaults), `nav.back()`, `toast()`.
// Keys: register with useKeys(handler, active) and handle 'back' to leave.

import { ScreenFrame, useApp } from '../ui/app'
import { Button, Header, Loader, Message, useAsync } from '../ui/components'

export function BookScreen(props: { active: boolean; id: string }) {
  const { shelf, nav } = useApp()
  const book = useAsync(() => shelf.book(props.id), [shelf, props.id])
  return (
    <ScreenFrame active={props.active}>
      <Header back title={book.data ? book.data.title : 'Book'} />
      <Loader state={book}>
        {(b) => (
          <Message text={'The ' + b.format.toUpperCase() + ' reader is not built yet.'}>
            <p class="hint">{b.pageCount ? b.pageCount + ' pages · ' : ''}{Math.round(b.sizeBytes / 1048576) + ' MB'}</p>
            <Button first onClick={() => window.open(shelf.bookFileUrl(b.id), '_blank')}>Open the file</Button>
            <Button onClick={() => nav.back()}>Back</Button>
          </Message>
        )}
      </Loader>
    </ScreenFrame>
  )
}
