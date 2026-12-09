// One source: Popular / Latest / Search with the source's own filters. Pages load as the
// grid scrolls (touch) or with "Load more" (d-pad).

import { useEffect, useRef, useState } from 'preact/hooks'
import { countChanged, defaultFilterValues } from '../../api/suwayomi-map'
import type { BrowseKind, FilterValue, Series, SortValue, SourceFilter, TriState } from '../../api/types'
import { ScreenFrame, useApp } from '../app'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import {
  Button, ChipTabs, CoverGrid, Header, Message, Row, SeriesCard, Sheet, Spinner, TextField, Toggle, errorText,
  useAsync, useNearEnd,
} from '../components'

interface Results {
  series: Series[]
  page: number
  hasNext: boolean
  loading: boolean
  error?: string
}

const EMPTY: Results = { series: [], page: 0, hasNext: true, loading: false }

export function SourceScreen(props: { active: boolean; id: string; query?: string; latest?: boolean }) {
  const { manga, nav } = useApp()
  const source = useAsync(() => manga.source(props.id), [manga, props.id])
  const [kind, setKind] = useState<BrowseKind>(props.query ? 'search' : props.latest ? 'latest' : 'popular')
  const [query, setQuery] = useState(props.query || '')
  const [submitted, setSubmitted] = useState(props.query || '')
  const [filters, setFilters] = useState<SourceFilter[] | null>(null)
  const [values, setValues] = useState<FilterValue[]>([])
  const [applied, setApplied] = useState<FilterValue[]>([])
  const [sheet, setSheet] = useState(false)
  const [res, setRes] = useState<Results>(EMPTY)
  const gen = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)

  const load = (reset: boolean): Promise<void> => {
    const cur = reset ? EMPTY : res
    if (cur.loading || (!reset && !cur.hasNext)) return Promise.resolve()
    const g = reset ? ++gen.current : gen.current
    const page = cur.page + 1
    setRes(Object.assign({}, cur, { loading: true, error: undefined }))
    return manga.browse(props.id, kind, page, kind === 'search' ? submitted : undefined, filters || undefined, applied).then(
      (r) => {
        if (g !== gen.current) return
        // Sources repeat entries across pages now and then; keep the first.
        const seen: { [id: number]: true } = {}
        cur.series.forEach((s) => { seen[s.id] = true })
        const fresh = r.series.filter((s) => !seen[s.id] && (seen[s.id] = true))
        setRes({ series: cur.series.concat(fresh), page, hasNext: r.hasNextPage, loading: false })
      },
      (e) => { if (g === gen.current) setRes(Object.assign({}, cur, { loading: false, error: errorText(e) })) },
    )
  }

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
    load(true)
  }, [kind, submitted, applied])

  usePullRefresh(scroller, () => load(true), { enabled: props.active && !sheet })
  useNearEnd(scroller, () => { if (!res.loading && res.hasNext && !res.error) load(false) }, [res])

  const openFilters = () => {
    setSheet(true)
    if (!filters) {
      manga.sourceFilters(props.id).then((f) => {
        setFilters(f)
        const d = defaultFilterValues(f)
        setValues(d)
        setApplied(d)
      }, () => setFilters([]))
    }
  }

  const s = source.data
  const tabs: { id: BrowseKind; label: string }[] = [{ id: 'popular', label: 'Popular' }]
  if (!s || s.supportsLatest) tabs.push({ id: 'latest', label: 'Latest' })
  tabs.push({ id: 'search', label: 'Search' })
  const changed = filters ? countChanged(filters, applied) : 0

  return (
    <ScreenFrame active={props.active}>
      <Header back title={s ? s.displayName : 'Source'}>
        <Button class={'btn-sm btn-ghost' + (changed ? ' is-accent' : '')} icon="filter" onClick={openFilters}>
          {changed ? 'Filters (' + changed + ')' : 'Filters'}
        </Button>
      </Header>
      <ChipTabs items={tabs} current={kind} onSelect={setKind} />
      {kind === 'search' ? (
        <div class="toolbar">
          <TextField value={query} onInput={setQuery} onSubmit={() => setSubmitted(query)} placeholder="Search this source"
            icon="search" type="search" autoFocus={!props.query} />
          <Button primary onClick={() => setSubmitted(query)}>Search</Button>
        </div>
      ) : null}
      <div class="page" data-vscroll="" ref={scroller}>
        {res.series.length ? (
          <CoverGrid>
            {res.series.map((m, i) => (
              <SeriesCard key={m.id} series={m} first={i === 0} inLibrary={m.inLibrary}
                onSelect={() => nav.push({ name: 'series', id: m.id })} />
            ))}
          </CoverGrid>
        ) : null}
        {res.loading ? <Spinner /> : null}
        {res.error ? <Message text={res.error} onRetry={() => load(res.series.length === 0)} first /> : null}
        {!res.loading && !res.error && !res.series.length ? <Message text="No results." /> : null}
        {!res.loading && !res.error && res.hasNext && res.series.length
          ? <div class="more"><Button onClick={() => load(false)}>Load more</Button></div>
          : null}
      </div>
      {sheet ? (
        <Sheet title="Filters" wide onClose={() => setSheet(false)}>
          {!filters ? <Spinner /> : filters.length === 0 ? <p class="hint">This source has no filters.</p> : (
            <div>
              <div class="toolbar">
                <Button first onClick={() => setValues(defaultFilterValues(filters))}>Reset</Button>
                <Button primary onClick={() => {
                  setApplied(values)
                  if (kind !== 'search') setKind('search')
                  setSheet(false)
                }}>Apply</Button>
              </div>
              <FilterList filters={filters} values={values} onChange={setValues} />
            </div>
          )}
        </Sheet>
      ) : null}
    </ScreenFrame>
  )
}

const TRI_NEXT: { [k in TriState]: TriState } = { ignore: 'include', include: 'exclude', exclude: 'ignore' }
const TRI_LABEL: { [k in TriState]: string } = { ignore: '–', include: 'Include', exclude: 'Exclude' }

/** Renders a source's filters; each change returns a new values array. */
function FilterList(props: { filters: SourceFilter[]; values: FilterValue[]; onChange: (v: FilterValue[]) => void }) {
  const [open, setOpen] = useState<number>(-1)
  const set = (i: number, v: FilterValue) => {
    const next = props.values.slice()
    next[i] = v
    props.onChange(next)
  }
  return (
    <div>
      {props.filters.map((f, i) => {
        const v = props.values[i]
        switch (f.kind) {
          case 'header': return <h3 key={i} class="sheet-section">{f.name}</h3>
          case 'separator': return <hr key={i} class="sep" />
          case 'checkbox': return <Row key={i} label={f.name} end={<Toggle on={!!v} />} onClick={() => set(i, !v)} />
          case 'tristate': return (
            <Row key={i} label={f.name} end={<span class={'tri tri-' + v}>{TRI_LABEL[v as TriState]}</span>}
              onClick={() => set(i, TRI_NEXT[v as TriState])} />
          )
          case 'text': return (
            <div key={i} class="filter-text">
              <span class="filter-label">{f.name}</span>
              <TextField value={String(v || '')} onInput={(t) => set(i, t)} placeholder={f.name} />
            </div>
          )
          case 'select': return (
            <Row key={i} label={f.name} end={<span class="choice">{f.values[Number(v)] || ''}</span>}
              onClick={() => set(i, (Number(v) + 1) % Math.max(1, f.values.length))} />
          )
          case 'sort': {
            const sv = v as SortValue | null
            return (
              <div key={i}>
                <h3 class="sheet-section">{f.name}</h3>
                {f.values.map((label, j) => {
                  const on = !!sv && sv.index === j
                  return (
                    <Row key={j} label={label} current={on} end={on ? (sv!.ascending ? 'Ascending' : 'Descending') : ''}
                      onClick={() => set(i, { index: j, ascending: on ? !sv!.ascending : false })} />
                  )
                })}
              </div>
            )
          }
          case 'group': {
            const children = (v as FilterValue[]) || []
            const isOpen = open === i
            const on = f.filters.filter((c, j) => children[j] !== (c as { default?: unknown }).default).length
            return (
              <div key={i}>
                <Row label={f.name} sub={on ? on + ' changed' : undefined} end={isOpen ? '▴' : '▾'}
                  onClick={() => setOpen(isOpen ? -1 : i)} />
                {isOpen ? (
                  <div class="filter-group">
                    <FilterList filters={f.filters} values={children} onChange={(c) => set(i, c)} />
                  </div>
                ) : null}
              </div>
            )
          }
          default: return null
        }
      })}
    </div>
  )
}
