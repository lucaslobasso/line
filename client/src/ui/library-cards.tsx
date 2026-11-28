// The library's three displays: cover grid, compact grid (title over the cover) and list.
// A series with progress and chapters left gets a "continue" affordance: a play button on the
// cover (touch / pointer), a button in the list, and a long press of Enter on the TV.

import { useRef } from 'preact/hooks'
import type { Series } from '../api/types'
import { Button, Cover, Icon, joinDot, relativeDate, useMenuEvent } from './components'
import { canContinue } from './library-view'

function Badges(props: { series: Series }) {
  const s = props.series
  if (!s.unreadCount && !s.downloadCount) return null
  return (
    <div class="card-badges">
      {s.unreadCount ? <span class="badge badge-secondary" title="Unread">{s.unreadCount}</span> : null}
      {s.downloadCount ? <span class="badge badge-dl" title="Downloaded">{s.downloadCount}</span> : null}
    </div>
  )
}

export function LibraryCard(props: {
  series: Series
  compact: boolean
  first?: boolean
  onOpen: () => void
  onContinue: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const s = props.series
  const cont = canContinue(s)
  useMenuEvent(ref, cont ? props.onContinue : undefined)
  return (
    <div
      ref={ref}
      class={'card' + (props.compact ? ' card-compact' : '')}
      data-f=""
      data-f-first={props.first ? '' : undefined}
      data-menu={cont ? '' : undefined}
      tabIndex={-1}
      onClick={props.onOpen}
    >
      <Cover path={s.coverPath} title={s.title}>
        <Badges series={s} />
        {cont ? (
          <span class="card-play" role="button" aria-label={'Continue ' + s.title} title="Continue reading"
            onClick={(e) => { e.stopPropagation(); props.onContinue() }}>
            <Icon name="play" />
          </span>
        ) : null}
        {props.compact ? <div class="card-over"><div class="card-over-title clamp-2">{s.title}</div></div> : null}
      </Cover>
      {props.compact ? null : <div class="card-meta"><div class="card-title clamp-2">{s.title}</div></div>}
    </div>
  )
}

export function LibraryRow(props: {
  series: Series
  first?: boolean
  onOpen: () => void
  onContinue: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const s = props.series
  const cont = canContinue(s)
  useMenuEvent(ref, cont ? props.onContinue : undefined)
  return (
    <div class="item">
      <div ref={ref} class="item-main" data-f="" data-f-first={props.first ? '' : undefined} data-menu={cont ? '' : undefined}
        tabIndex={-1} onClick={props.onOpen}>
        <div class="item-thumb"><Cover path={s.coverPath} title={s.title} width={160} /></div>
        <div class="item-text">
          <div class="item-title">{s.title}</div>
          <div class="item-sub">
            {joinDot([
              s.unreadCount ? s.unreadCount + ' unread' : 'All read',
              s.lastReadAt ? 'Read ' + relativeDate(s.lastReadAt).toLowerCase() : null,
              s.downloadCount ? s.downloadCount + ' downloaded' : null,
            ])}
          </div>
        </div>
      </div>
      {cont ? <Button class="btn-icon btn-ghost" icon="play" label={'Continue ' + s.title} onClick={props.onContinue} /> : null}
    </div>
  )
}
