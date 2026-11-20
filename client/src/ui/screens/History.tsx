// History: the last chapter read of each series, newest first. Opening resumes it.

import { useState } from 'preact/hooks'
import type { HistoryItem } from '../../api/types'
import { useApp } from '../app'
import { Header, Loader, Message, Row, Sheet, chapterLabel, errorText, useAsync, useReactivated } from '../components'
import { ChapterItem } from './items'
import { GroupedByDay } from './Updates'

export function HistoryScreen(props: { active: boolean }) {
  const { manga, nav, toast } = useApp()
  const list = useAsync(() => manga.history(60), [manga])
  const [menu, setMenu] = useState<HistoryItem | null>(null)
  // Coming back from the reader: show the new position.
  useReactivated(props.active, list.reload)

  const resume = (it: HistoryItem) => {
    if (!it.chapter.isRead) {
      nav.push({ name: 'reader', seriesId: it.series.id, chapterId: it.chapter.id })
      return
    }
    // Finished: continue with the next chapter, like Tachiyomi's resume button.
    manga.chapters(it.series.id).then((chs) => {
      const next = chs.filter((c) => c.sourceOrder > it.chapter.sourceOrder && !c.isRead)
        .sort((a, b) => a.sourceOrder - b.sourceOrder)[0]
      nav.push({ name: 'reader', seriesId: it.series.id, chapterId: next ? next.id : it.chapter.id })
    }, (e) => toast(errorText(e)))
  }

  return (
    <div class="tab-screen">
      <Header title="History" />
      <div class="page" data-vscroll="">
        <Loader state={list}>
          {(items) => items.length === 0
            ? <Message icon="history" title="Nothing read yet" text="Chapters you read show up here." />

            : <GroupedByDay items={items} dateOf={(it) => it.chapter.lastReadAt} render={(it) => (
              <ChapterItem key={it.series.id} item={it} history onOpen={() => resume(it)} onMenu={() => setMenu(it)} />
            )} />}
        </Loader>
      </div>
      {menu ? (
        <Sheet title={menu.series.title} onClose={() => setMenu(null)}>
          <Row first label={'Resume ' + chapterLabel(menu.chapter)} icon="play" onClick={() => { setMenu(null); resume(menu) }} />
          <Row label="Open series" icon="library" onClick={() => { setMenu(null); nav.push({ name: 'series', id: menu.series.id }) }} />
        </Sheet>
      ) : null}
    </div>
  )
}
