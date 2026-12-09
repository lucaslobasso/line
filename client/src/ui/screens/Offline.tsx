// Settings > Offline: what is stored on this device (chapters and books), downloads in progress,
// and a way to open or remove each item. Works without the server: tap an item to read it.

import { activeJobs, cancelDownload, offlineSupported, removeAllOffline, removeOffline } from '../../offline/downloads'
import { useOffline } from '../../offline/hooks'
import { formatBytes } from '../../offline/index-store'
import { offlineIndex } from '../../offline/sync'
import type { OfflineEntry } from '../../offline/index-store'
import { useApp } from '../app'
import { Button, Row, errorText } from '../components'

export function OfflineSection() {
  const { nav, toast } = useApp()
  useOffline()
  if (!offlineSupported()) {
    return <p class="hint">Offline storage needs a secure page (https or localhost) in a recent browser.</p>
  }
  const jobs = activeJobs()
  const entries = offlineIndex.list()
  const open = (e: OfflineEntry) => {
    if (e.kind === 'chapter' && e.seriesId != null && e.chapter) nav.push({ name: 'reader', seriesId: e.seriesId, chapterId: e.chapter.id })
    else if (e.kind === 'book' && e.book) nav.push({ name: 'bookDetail', id: e.book.id })
  }
  return (
    <div>
      <Row icon="download" label="Server downloads" sub="Chapters being fetched to the server" onClick={() => nav.push({ name: 'downloads' })} />
      {jobs.map((j) => (
        <Row key={j.key} label={j.title} sub={j.total ? 'Downloading ' + j.done + ' / ' + j.total : 'Preparing…'}
          end={<span class="spinner spinner-sm" />} onClick={() => cancelDownload(j.key)} />
      ))}
      {jobs.length ? <p class="hint">Select a download to cancel it.</p> : null}
      {entries.length === 0 && !jobs.length ? <p class="hint">Nothing downloaded. Use "Download for offline" on a chapter or a book.</p> : null}
      {entries.map((e) => (
        <Row key={e.key} icon={e.kind === 'book' ? 'book' : 'library'} label={e.title}
          sub={(e.subtitle ? e.subtitle + ' · ' : '') + formatBytes(e.bytes)}
          end={<Button class="btn-icon btn-ghost" icon="trash" label="Remove from this device"
            onClick={() => { removeOffline(e.key).then(undefined, (er) => toast(errorText(er))) }} />}
          onClick={() => open(e)} />
      ))}
      {entries.length ? (
        <div class="toolbar">
          <span class="hint">{entries.length} items · {formatBytes(offlineIndex.totalBytes())}</span>
          <Button class="btn-sm btn-danger" icon="trash" onClick={() => { removeAllOffline().then(() => toast('Offline items removed'), (er) => toast(errorText(er))) }}>Remove all</Button>
        </div>
      ) : null}
    </div>
  )
}
