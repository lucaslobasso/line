// Downloads: Suwayomi's download queue (chapters being fetched to the server). Polls every
// 1.5 s while the screen is shown; a poll that changes nothing does not re-render. The device's
// own offline storage is a separate list (Settings > Offline), linked from here.

import { useEffect, useRef, useState } from 'preact/hooks'
import type { DownloadItem, DownloadStatus } from '../../api/types'
import { ScreenFrame, useApp } from '../app'
import { ConfirmDialog } from '../Dialog'
import { Button, Cover, Header, Message, Spinner, chapterLabel, errorText, joinDot, useFirstFocus } from '../components'
import { statusSignature, stateText, summarize, summaryText } from './downloads-view'

const POLL_MS = 1500

export function DownloadsScreen(props: { active: boolean }) {
  const { manga, nav, toast } = useApp()
  const [status, setStatus] = useState<DownloadStatus | null>(null)
  const [error, setError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const sig = useRef('')
  const timer = useRef(0)

  const load = () => {
    window.clearTimeout(timer.current)
    return manga.downloadStatus().then((s) => {
      const next = statusSignature(s)
      if (next !== sig.current) {
        sig.current = next
        setStatus(s)
      }
      setError('')
    }, (e) => setError(errorText(e)))
  }

  // Poll while this screen is the visible one and the page is in the foreground.
  useEffect(() => {
    if (!props.active) return
    let live = true
    const tick = () => {
      if (!live) return
      const run = document.hidden ? Promise.resolve() : load()
      run.then(() => { if (live) timer.current = window.setTimeout(tick, POLL_MS) })
    }
    tick()
    return () => { live = false; window.clearTimeout(timer.current) }
  }, [props.active, manga])

  const act = (p: Promise<void>, done?: string) => {
    p.then(() => { if (done) toast(done); return load() }, (e) => toast(errorText(e)))
  }

  const items = status ? status.items : []
  const sum = summarize(items)
  const running = status ? status.running : true
  useFirstFocus(!!status, props.active)

  const finished = items.filter((i) => i.state === 'finished')
  const failed = items.filter((i) => i.state === 'error')

  return (
    <ScreenFrame active={props.active}>
      <Header title="Downloads" subtitle={status ? summaryText(sum, running) : undefined} back>
        {status && sum.pending ? (
          <Button class="btn-sm" icon={running ? 'pause' : 'play'} first onClick={() => act(manga.setDownloaderRunning(!running))}>
            {running ? 'Pause' : 'Resume'}
          </Button>
        ) : null}
      </Header>
      {status && items.length ? (
        <div class="toolbar">
          {failed.length ? (
            <Button class="btn-sm" icon="refresh" onClick={() => act(manga.retryDownloads(failed.map((i) => i.chapterId)), 'Retrying ' + failed.length)}>
              Retry failed
            </Button>
          ) : null}
          {finished.length ? (
            <Button class="btn-sm" icon="check-all" onClick={() => act(manga.dequeueDownloads(finished.map((i) => i.chapterId)))}>
              Clear finished
            </Button>
          ) : null}
          <Button class="btn-sm btn-danger" icon="trash" onClick={() => setConfirmClear(true)}>Clear queue</Button>
        </div>
      ) : null}
      <div class="page" data-vscroll="">
        {!status && !error ? <Spinner /> : null}
        {!status && error ? <Message error text={error} onRetry={load} first /> : null}
        {status && !items.length ? (
          <Message icon="download" title="Nothing downloading" text="Chapters you download to the server show up here while they are fetched.">
            <Button first icon="library" onClick={() => nav.tab('settings')}>On this device</Button>
          </Message>
        ) : null}
        {status && items.length ? (
          <div class="list">
            {items.map((it, i) => (
              <QueueRow
                key={it.chapterId}
                it={it}
                running={running}
                first={i === 0}
                onOpen={() => nav.push({ name: 'series', id: it.seriesId })}
                onRemove={() => act(manga.dequeueDownloads([it.chapterId]))}
                onRetry={() => act(manga.retryDownloads([it.chapterId]), 'Retrying')}
              />
            ))}
          </div>
        ) : null}
        {status && items.length ? (
          <p class="hint">
            These are chapters being fetched to the server. Chapters stored on this device are under Settings &gt; Offline.
          </p>
        ) : null}
        {error && status ? <p class="hint">Cannot reach the server, retrying: {error}</p> : null}
      </div>
      {confirmClear ? (
        <ConfirmDialog
          danger
          title="Clear the download queue?"
          text={'The ' + (sum.pending ? sum.pending + ' waiting and downloading chapter' + (sum.pending === 1 ? '' : 's') + ' will be cancelled. ' : '') +
            'Chapters already downloaded stay on the server.'}
          confirm="Clear queue"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => { setConfirmClear(false); act(manga.clearDownloadQueue(), 'Queue cleared') }}
        />
      ) : null}
    </ScreenFrame>
  )
}

function QueueRow(props: {
  it: DownloadItem
  running: boolean
  first?: boolean
  onOpen: () => void
  onRemove: () => void
  onRetry: () => void
}) {
  const it = props.it
  const failed = it.state === 'error'
  return (
    <div class={'item queue-item' + (it.state === 'finished' ? ' is-read' : '')}>
      <div class="item-main" data-f="" data-f-first={props.first ? '' : undefined} tabIndex={-1} onClick={props.onOpen}>
        <div class="item-thumb"><Cover path={it.coverPath} title={it.seriesTitle} width={160} /></div>
        <div class="item-text">
          <div class="item-title">{it.seriesTitle || 'Series ' + it.seriesId}</div>
          <div class={'item-sub' + (failed ? ' queue-failed' : '')}>
            {joinDot([chapterLabel({ name: it.chapterName, number: it.chapterNumber }), stateText(it, props.running)])}
          </div>
          {it.state === 'downloading' || (failed && it.progress > 0) ? (
            <div class={'progress' + (failed ? ' progress-danger' : '')}>
              <div class="progress-fill" style={{ width: Math.round(it.progress * 100) + '%' }} />
            </div>
          ) : null}
        </div>
      </div>
      {failed ? <Button class="btn-icon btn-ghost" icon="refresh" label="Retry" onClick={props.onRetry} /> : null}
      <Button class="btn-icon btn-ghost" icon={it.state === 'finished' ? 'check' : 'close'}
        label={it.state === 'finished' ? 'Clear' : 'Remove from queue'} onClick={props.onRemove} />
    </div>
  )
}
