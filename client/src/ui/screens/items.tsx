// List rows shared by Updates, History and the series chapter list.

import { useRef } from 'preact/hooks'
import type { Chapter, ChapterWithSeries } from '../../api/types'
import { Button, Cover, chapterLabel, joinDot, relativeDate, timeOfDay, useMenuEvent } from '../components'
import { Icon } from '../transit/src/Icon'

function pageNote(c: Chapter): string {
  if (c.isRead || c.lastPageRead <= 0) return ''
  return 'Page ' + (c.lastPageRead + 1) + (c.pageCount ? ' / ' + c.pageCount : '')
}

/** A chapter with its series cover (Updates, History). */
export function ChapterItem(props: {
  item: ChapterWithSeries
  onOpen: () => void
  onMenu?: () => void
  onDownload?: () => void
  /** History: show when it was read instead of the read state. */
  history?: boolean
  first?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useMenuEvent(ref, props.onMenu)
  const { chapter: c, series: s } = props.item
  return (
    <div class={'item' + (c.isRead && !props.history ? ' is-read' : '')}>
      <div
        ref={ref}
        class="item-main"
        data-f=""
        data-f-first={props.first ? '' : undefined}
        data-menu={props.onMenu ? '' : undefined}
        tabIndex={-1}
        onClick={props.onOpen}
      >
        <div class="item-thumb"><Cover path={s.coverPath} title={s.title} width={160} /></div>
        <div class="item-text">
          <div class="item-title">{s.title}</div>
          <div class="item-sub">
            {joinDot([chapterLabel(c), props.history ? timeOfDay(c.lastReadAt) : pageNote(c)])}
          </div>
        </div>
      </div>
      {props.onDownload && !c.isDownloaded
        ? <Button class="btn-icon btn-ghost" icon="download" label="Download" onClick={props.onDownload} />
        : null}
      {c.isDownloaded ? <span class="item-flag" title="Downloaded"><Icon name="check-circle" /></span> : null}
      {props.onMenu ? <Button class="btn-icon btn-ghost" icon="more-vertical" label="More" onClick={props.onMenu} /> : null}
    </div>
  )
}

/** A row in a series' chapter list. */
export function ChapterRow(props: {
  chapter: Chapter
  onOpen: () => void
  onMenu: () => void
  onDownload: () => void
  downloading?: boolean
  /** Stored on this device for offline reading. */
  offline?: boolean
  first?: boolean
  fk?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useMenuEvent(ref, props.onMenu)
  const c = props.chapter
  return (
    <div class={'item chapter' + (c.isRead ? ' is-read' : '')}>
      <div
        ref={ref}
        class="item-main"
        data-f=""
        data-fk={props.fk}
        data-f-first={props.first ? '' : undefined}
        data-menu=""
        tabIndex={-1}
        onClick={props.onOpen}
      >
        <div class="item-text">
          <div class="item-title">
            {c.isBookmarked ? <span class="bookmark-mark"><Icon name="bookmark-filled" /></span> : null}
            {chapterLabel(c)}
          </div>
          <div class="item-sub">{joinDot([relativeDate(c.uploadDate), c.scanlator, pageNote(c), props.offline ? 'Offline' : null])}</div>
        </div>
      </div>
      {c.isDownloaded
        ? <span class="item-flag" title="Downloaded on the server"><Icon name="check-circle" /></span>
        : props.downloading
          ? <span class="item-flag is-busy" title="Downloading"><span class="spinner spinner-sm" /></span>
          : <Button class="btn-icon btn-ghost" icon="download" label="Download to server" onClick={props.onDownload} />}
    </div>
  )
}
