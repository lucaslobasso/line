// Library: categories as tabs, a grid of covers with unread badges, filter and sort.

import { useState } from 'preact/hooks'
import type { Category, Series } from '../../api/types'
import { loadLibraryView, saveLibraryView } from '../../store'
import type { LibrarySort, LibraryView } from '../../store'
import { useApp } from '../app'
import {
  Button, ChipTabs, CoverGrid, Header, Message, Row, SeriesCard, Sheet, Spinner, TextField, Toggle, errorText, useAsync,
  useFirstFocus, useReactivated,
} from '../components'
import { applyView, inCategory, libraryTabs, SORT_LABEL } from '../library-view'

export function LibraryScreen(props: { active: boolean }) {
  const { manga, nav } = useApp()
  const data = useAsync(() => Promise.all([manga.categories(), manga.library()]), [manga])
  // The tab stays mounted: back from a series or another tab, refresh unread counts in place.
  useReactivated(props.active, data.reload)
  useFirstFocus(!!data.data, props.active)

  const [view, setViewState] = useState<LibraryView>(loadLibraryView)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [sheet, setSheet] = useState(false)
  const setView = (v: LibraryView) => {
    saveLibraryView(v)
    setViewState(v)
  }

  let body
  let tabs: Category[] = []
  if (data.data) {
    const [cats, all] = data.data
    tabs = libraryTabs(cats, all)
    const tab = tabs[Math.min(view.tab, tabs.length - 1)]
    const shown = applyView(all.filter((s) => inCategory(s, tab)), view, query)
    body = all.length === 0
      ? (
        <Message icon="library" title="Your library is empty" text="Find series in Browse and add them.">
          <Button primary first icon="browse" onClick={() => nav.tab('browse')}>Browse sources</Button>
        </Message>
      )
      : shown.length === 0
        ? <Message icon={view.unreadOnly || view.downloadedOnly || query.trim() ? 'filter' : 'library'}
          text={view.unreadOnly || view.downloadedOnly || query.trim() ? 'Nothing here with these filters.' : 'No series in this category.'} />
        : (
          <CoverGrid>
            {shown.map((s: Series, i: number) => (
              <SeriesCard
                key={s.id}
                series={s}
                first={i === 0}
                badge={s.unreadCount}
                badge2={s.downloadCount}
                onSelect={() => nav.push({ name: 'series', id: s.id })}
              />
            ))}
          </CoverGrid>
        )
  } else if (data.error) {
    body = <Message error text={errorText(data.error)} onRetry={data.reload} first />

  } else {
    body = <Spinner />
  }

  const filtered = view.unreadOnly || view.downloadedOnly
  return (
    <div class="tab-screen">
      <Header title="Library" subtitle={data.data ? data.data[1].length + ' series' : undefined}>
        <Button class="btn-icon btn-ghost" icon="search" label="Search library" onClick={() => setSearching(!searching)} />
        <Button class={'btn-icon btn-ghost' + (filtered ? ' is-accent' : '')} icon="filter" label="Filter and sort" onClick={() => setSheet(true)} />
        <Button class="btn-icon btn-ghost" icon="refresh" label="Reload" onClick={data.reload} />
      </Header>
      {searching ? (
        <div class="toolbar">
          <TextField value={query} onInput={setQuery} placeholder="Search library" icon="search" autoFocus />
        </div>
      ) : null}
      {tabs.length > 1 ? (
        <ChipTabs
          items={tabs.map((c, i) => ({
            id: i,
            label: c.name,
            badge: data.data ? data.data[1].filter((s) => inCategory(s, c)).length : 0,
          }))}
          current={Math.min(view.tab, tabs.length - 1)}
          onSelect={(i) => setView(Object.assign({}, view, { tab: i }))}
        />
      ) : null}
      <div class="page" data-vscroll="">{body}</div>
      {sheet ? <LibrarySheet view={view} setView={setView} onClose={() => setSheet(false)} /> : null}
    </div>
  )
}

function LibrarySheet(props: { view: LibraryView; setView: (v: LibraryView) => void; onClose: () => void }) {
  const v = props.view
  const set = (patch: Partial<LibraryView>) => props.setView(Object.assign({}, v, patch))
  const sorts = Object.keys(SORT_LABEL) as LibrarySort[]
  return (
    <Sheet title="Filter and sort" onClose={props.onClose}>
      <h3 class="sheet-section">Filter</h3>
      <Row label="Unread" first end={<Toggle on={v.unreadOnly} />} onClick={() => set({ unreadOnly: !v.unreadOnly })} />
      <Row label="Downloaded" end={<Toggle on={v.downloadedOnly} />} onClick={() => set({ downloadedOnly: !v.downloadedOnly })} />
      <h3 class="sheet-section">Sort</h3>
      {sorts.map((s) => (
        <Row
          key={s}
          label={SORT_LABEL[s]}
          current={v.sort === s}
          end={v.sort === s ? (v.desc ? 'Reversed' : 'Default') : ''}
          onClick={() => set(v.sort === s ? { desc: !v.desc } : { sort: s, desc: false })}
        />
      ))}
    </Sheet>
  )
}
