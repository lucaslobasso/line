// Manga (the library): categories as tabs; cover grid, compact grid or list; filters, sort, and
// a continue button for series in progress. Top right: Updates (new chapters, with the badge) and
// History, pages pushed on top of this tab.

import { useRef, useState } from 'preact/hooks'
import type { Category, Series } from '../../api/types'
import { loadLibraryView, saveLibraryView } from '../../store'
import type { LibraryMode, LibrarySize, LibrarySort, LibraryView } from '../../store'
import { useApp } from '../app'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import {
  Button, Chip, ChipTabs, Header, Message, Row, Sheet, Spinner, TextField, Toggle, errorText, useAsync, useFirstFocus,
  useReactivated,
} from '../components'
import { continueChapter } from '../chapters'
import { LibraryCard, LibraryRow } from '../library-cards'
import { activeFilterCount, applyView, FILTERS, inCategory, libraryTabs, SORT_LABEL } from '../library-view'
import type { IconName } from '../components'

const MODES: { mode: LibraryMode; label: string; icon: IconName }[] = [
  { mode: 'grid', label: 'Grid', icon: 'grid' },
  { mode: 'compact', label: 'Compact grid', icon: 'compact-grid' },
  { mode: 'list', label: 'List', icon: 'list-view' },
]
const SIZES: { size: LibrarySize; label: string }[] = [
  { size: 's', label: 'Small' },
  { size: 'm', label: 'Medium' },
  { size: 'l', label: 'Large' },
]

export function LibraryScreen(props: { active: boolean }) {
  const { manga, nav, toast, newChapters, checkUpdates } = useApp()
  const data = useAsync(() => Promise.all([manga.categories(), manga.library()]), [manga])
  // The tab stays mounted: back from a series or another tab, refresh unread counts in place.
  useReactivated(props.active, data.reload)
  useFirstFocus(!!data.data, props.active)
  const page = useRef<HTMLDivElement>(null)

  const [view, setViewState] = useState<LibraryView>(loadLibraryView)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [sheet, setSheet] = useState(false)
  const setView = (v: LibraryView) => {
    saveLibraryView(v)
    setViewState(v)
  }

  const open = (s: Series) => nav.push({ name: 'series', id: s.id })
  // Resume: the chapter list is fetched on demand (the library query has no chapters).
  const resume = (s: Series) => {
    manga.chapters(s.id).then((cs) => {
      const c = continueChapter(cs)
      // Caught up: the chapter read last, where it was left (see continueChapter).
      if (c) nav.push({ name: 'reader', seriesId: s.id, chapterId: c.id, keepPlace: c.isRead })
      else open(s)
    }, (e) => toast(errorText(e)))
  }

  const filters = activeFilterCount(view)
  let body
  let tabs: Category[] = []
  if (data.data) {
    const [cats, all] = data.data
    tabs = libraryTabs(cats, all)
    const tab = tabs[Math.min(view.tab, tabs.length - 1)]
    const shown = applyView(all.filter((s) => inCategory(s, tab)), view, query)
    const filtered = filters > 0 || !!query.trim()
    body = all.length === 0
      ? (
        <Message icon="library" title="Your library is empty" text="Find series in Search and add them.">
          <Button primary first icon="search" onClick={() => nav.tab('search')}>Search sources</Button>
        </Message>
      )
      : shown.length === 0
        ? (
          <Message icon={filtered ? 'filter' : 'library'} text={filtered ? 'Nothing here with these filters.' : 'No series in this category.'}>
            {filters > 0 ? <Button first icon="close" onClick={() => setView(resetFilters(view))}>Clear filters</Button> : null}
          </Message>
        )
        : view.mode === 'list'
          ? (
            <div class="list">
              {shown.map((s, i) => (
                <LibraryRow key={s.id} series={s} first={i === 0} onOpen={() => open(s)} onContinue={() => resume(s)} />
              ))}
            </div>
          )
          : (
            <div class={'grid size-' + view.size + (view.mode === 'compact' ? ' grid-compact' : '')}>
              {shown.map((s, i) => (
                <LibraryCard key={s.id} series={s} compact={view.mode === 'compact'} first={i === 0}
                  onOpen={() => open(s)} onContinue={() => resume(s)} />
              ))}
            </div>
          )
  } else if (data.error) {
    body = <Message error text={errorText(data.error)} onRetry={data.reload} first />
  } else {
    body = <Spinner />
  }

  usePullRefresh(page, () => Promise.all([data.reload(), checkUpdates()]).then(() => undefined), { enabled: props.active && !sheet })
  const nextMode = MODES[(MODES.findIndex((m) => m.mode === view.mode) + 1) % MODES.length]
  const curMode = MODES.filter((m) => m.mode === view.mode)[0]
  return (
    <div class="tab-screen">
      <Header title="Manga" subtitle={data.data ? data.data[1].length + ' series' : undefined}>
        <Button class="btn-icon btn-ghost" icon="search" label="Search library" onClick={() => setSearching(!searching)} />
        <Button class="btn-icon btn-ghost" icon={curMode.icon} label={curMode.label + ' (change display)'}
          onClick={() => setView(Object.assign({}, view, { mode: nextMode.mode }))} />
        <span class="btn-wrap">
          <Button class={'btn-icon btn-ghost' + (filters ? ' is-accent' : '')} icon="filter"
            label={filters ? 'Filter and sort, ' + filters + ' active' : 'Filter and sort'} onClick={() => setSheet(true)} />
          {filters ? <span class="badge badge-paper btn-badge tnum">{filters}</span> : null}
        </span>
        <Button class="btn-icon btn-ghost btn-phone-hide" icon="refresh" label="Reload" onClick={data.reload} />
        <span class="header-sep" aria-hidden="true" />
        <span class="btn-wrap">
          <Button class="btn-sm btn-collapse" icon="updates" fk="manga-updates"
            label={newChapters ? 'Updates, ' + newChapters + ' new' : 'Updates'} onClick={() => nav.push({ name: 'updates' })}>Updates</Button>
          {newChapters ? <span class="badge badge-paper btn-badge btn-badge-corner tnum">{newChapters > 99 ? '99+' : newChapters}</span> : null}
        </span>
        <Button class="btn-sm btn-collapse" icon="history" fk="manga-history" label="History" onClick={() => nav.push({ name: 'history' })}>History</Button>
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
      <div class="page" data-vscroll="" ref={page}>{body}</div>
      {sheet ? <LibrarySheet view={view} setView={setView} onClose={() => setSheet(false)} /> : null}
    </div>
  )
}

function resetFilters(v: LibraryView): LibraryView {
  const patch: { [k: string]: boolean } = {}
  FILTERS.forEach((f) => { patch[f.key] = false })
  return Object.assign({}, v, patch)
}

function LibrarySheet(props: { view: LibraryView; setView: (v: LibraryView) => void; onClose: () => void }) {
  const v = props.view
  const set = (patch: Partial<LibraryView>) => props.setView(Object.assign({}, v, patch))
  const sorts = Object.keys(SORT_LABEL) as LibrarySort[]
  const count = activeFilterCount(v)
  return (
    <Sheet title="Filter and sort" sub={count ? count + ' filter' + (count > 1 ? 's' : '') + ' on' : undefined} onClose={props.onClose}>
      <h3 class="sheet-section">Display</h3>
      {MODES.map((m, i) => (
        <Row key={m.mode} first={i === 0} icon={m.icon} label={m.label} current={v.mode === m.mode}
          end={v.mode === m.mode ? 'On' : ''} onClick={() => set({ mode: m.mode })} />
      ))}
      {v.mode !== 'list' ? (
        <div class="chip-line">
          <span class="chip-line-label">Cover size</span>
          {SIZES.map((z) => (
            <Chip key={z.size} current={v.size === z.size} onClick={() => set({ size: z.size })}>{z.label}</Chip>
          ))}
        </div>
      ) : null}
      <h3 class="sheet-section">Filter</h3>
      {FILTERS.map((f) => (
        <Row key={f.key} label={f.label} end={<Toggle on={v[f.key]} />} onClick={() => set({ [f.key]: !v[f.key] })} />
      ))}
      {count ? <Row icon="close" label="Clear filters" onClick={() => props.setView(resetFilters(v))} /> : null}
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
