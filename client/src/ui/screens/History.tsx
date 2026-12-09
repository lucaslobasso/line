// History: the last chapter read of each series, newest first. Opening resumes it. A page on top
// of the Manga tab (its History button), so it has a back button.

import { useRef, useState } from 'preact/hooks'
import type { HistoryItem } from '../../api/types'
import { ScreenFrame, useApp } from '../app'
import type { Nav } from '../app'
import type { MangaApi } from '../../api/types'
import { useSyncedState } from '../synced-state'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import { ConfirmDialog } from '../Dialog'
import { Button, Header, Loader, Message, Row, Sheet, TextField, chapterLabel, errorText, useAsync, useReactivated } from '../components'
import { resumeTarget } from '../chapters'
import { ChapterItem } from './items'
import { EMPTY_HISTORY, clearHistory, removeHistory, sanitizeHistory, visibleHistory } from './list-hide'
import type { HistoryHidden } from './list-hide'
import { GroupedByDay } from './Updates'

export const HIDDEN_KEY = 'history.hidden'

/** Opens the reader where a history entry left off (also Home's "Continue reading"). */
export function resumeHistory(manga: MangaApi, nav: Nav, toast: (t: string) => void, it: HistoryItem): void {
  if (!it.chapter.isRead) {
    nav.push({ name: 'reader', seriesId: it.series.id, chapterId: it.chapter.id })
    return
  }
  // Finished: continue with the next chapter (or, caught up, its last page; see resumeTarget).
  manga.chapters(it.series.id).then((chs) => {
    const t = resumeTarget(it.chapter, chs)
    nav.push({ name: 'reader', seriesId: it.series.id, chapterId: t.chapterId, keepPlace: t.keepPlace })
  }, (e) => toast(errorText(e)))
}

export function HistoryScreen(props: { active: boolean }) {
  const { manga, nav, toast } = useApp()
  const list = useAsync(() => manga.history(60), [manga])
  const [menu, setMenu] = useState<HistoryItem | null>(null)
  const [query, setQuery] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [hidden, setHidden] = useSyncedState<HistoryHidden>(HIDDEN_KEY, sanitizeHistory, EMPTY_HISTORY, props.active)
  // Coming back from the reader: show the new position.
  useReactivated(props.active, list.reload)

  const page = useRef<HTMLDivElement>(null)
  usePullRefresh(page, list.reload, { enabled: props.active && !menu && !confirmClear })

  const resume = (it: HistoryItem) => resumeHistory(manga, nav, toast, it)

  const all = list.data || []
  const open = visibleHistory(all, hidden, '')
  const shown = visibleHistory(all, hidden, query)

  return (
    <ScreenFrame active={props.active}>
      <Header back title="History">
        <Button class="btn-sm btn-danger" icon="trash" disabled={!open.length} onClick={() => setConfirmClear(true)}>Clear all</Button>
      </Header>
      {open.length ? (
        <div class="toolbar toolbar-search">
          <TextField value={query} onInput={setQuery} placeholder="Search history" icon="search" type="search" first />
        </div>
      ) : null}
      <div class="page" data-vscroll="" ref={page}>
        <Loader state={list}>
          {() => open.length === 0
            ? <Message icon="history" title={all.length ? 'History cleared' : 'Nothing read yet'}
                text={all.length ? 'Chapters you read from now on show up here.' : 'Chapters you read show up here.'}>
                {all.length ? <Button first icon="undo" onClick={() => setHidden({ before: 0, series: {} })}>Show cleared history</Button> : null}
              </Message>
            : shown.length === 0
              ? <Message icon="search" title="No matches" text={'Nothing in your history matches "' + query.trim() + '".'}>
                  <Button onClick={() => setQuery('')}>Clear search</Button>
                </Message>
            : <GroupedByDay items={shown} dateOf={(it) => it.chapter.lastReadAt} render={(it) => (
              <ChapterItem key={it.series.id} item={it} history onOpen={() => resume(it)} onMenu={() => setMenu(it)} />
            )} />}
        </Loader>
      </div>
      {menu ? (
        <Sheet title={menu.series.title} onClose={() => setMenu(null)}>
          <div class="list list-menu">
            <Row first label={'Resume ' + chapterLabel(menu.chapter)} icon="play" onClick={() => { setMenu(null); resume(menu) }} />
   <Row label="Remove from history" icon="close" onClick={() => { setHidden(removeHistory(hidden, menu)); setMenu(null) }} />
            <Row label="Open series" icon="library" onClick={() => { setMenu(null); nav.push({ name: 'series', id: menu.series.id }) }} />
          </div>
        </Sheet>
      ) : null}
      {confirmClear ? (
        <ConfirmDialog
          danger
          title="Clear history?"
          text={'All ' + open.length + ' entries are removed from this list on all your devices. Your read chapters and progress are not changed.'}
          confirm="Clear all"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => { setConfirmClear(false); setHidden(clearHistory(all, hidden)); setQuery('') }}
        />
      ) : null}
    </ScreenFrame>
  )
}
