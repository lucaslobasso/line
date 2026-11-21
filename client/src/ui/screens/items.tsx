// List rows shared by Updates, History and the series chapter list.

import { useEffect, useRef } from 'preact/hooks'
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

/** Calls `fn` when a finger rests on the element for TOUCH_HOLD_MS without moving (touch long press). */
const TOUCH_HOLD_MS = 500
function useTouchHold(ref: { current: HTMLElement | null }, fn: (() => void) | undefined, fired: { current: boolean }): void {
  const fnRef = useRef(fn)
  fnRef.current = fn
  const has = !!fn
  useEffect(() => {
    const el = ref.current
    if (!el || !has) return
    let timer = 0
    const cancel = () => { window.clearTimeout(timer); timer = 0 }
    const start = () => {
      cancel()
      fired.current = false
      timer = window.setTimeout(() => {
        timer = 0
        fired.current = true
        if (fnRef.current) fnRef.current()
      }, TOUCH_HOLD_MS)
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', cancel, { passive: true })
    el.addEventListener('touchend', cancel)
    el.addEventListener('touchcancel', cancel)
    return () => {
      cancel()
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', cancel)
      el.removeEventListener('touchend', cancel)
      el.removeEventListener('touchcancel', cancel)
    }
  }, [has])
}

/**
 * A row in a series' chapter list. In select mode (`selecting`) the row shows a check box and a
 * press toggles it; otherwise a press opens the chapter, holding Enter / a finger starts
 * selecting (`onSelectStart`) and the buttons at the end download or open the chapter menu.
 */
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
  selecting?: boolean
  selected?: boolean
  onToggle?: () => void
  onSelectStart?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  useMenuEvent(ref, props.selecting ? undefined : props.onSelectStart || props.onMenu)
  useTouchHold(ref, props.selecting ? undefined : props.onSelectStart, held)
  const c = props.chapter
  const press = () => {
    if (held.current) {
      held.current = false
      return
    }
    if (props.selecting) {
      if (props.onToggle) props.onToggle()
    } else props.onOpen()
  }
  return (
    <div class={'item chapter' + (c.isRead ? ' is-read' : '') + (props.selected ? ' is-selected' : '')}>
      <div
        ref={ref}
        class="item-main"
        data-f=""
        data-fk={props.fk}
        data-f-first={props.first ? '' : undefined}
        data-menu={props.selecting ? undefined : ''}
        aria-selected={props.selecting ? (props.selected ? 'true' : 'false') : undefined}
        tabIndex={-1}
        onClick={press}
      >
        {props.selecting ? (
          <span class={'sel-box' + (props.selected ? ' is-on' : '')}>{props.selected ? <Icon name="check" /> : null}</span>
        ) : null}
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
        : props.selecting
          ? null
          : props.downloading
            ? <span class="item-flag is-busy" title="Downloading"><span class="spinner spinner-sm" /></span>
            : <Button class="btn-icon btn-ghost" icon="download" label="Download to server" onClick={props.onDownload} />}
      {props.selecting ? null : <Button class="btn-icon btn-ghost" icon="more-vertical" label="Chapter actions" onClick={props.onMenu} />}
    </div>
  )
}
