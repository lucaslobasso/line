// Global search: one query across every source in the picked languages, a row per source.
// A few sources are asked at a time so the server and the sites are not flooded.

import { useEffect, useRef, useState } from 'preact/hooks'
import type { Series, Source } from '../../api/types'
import { loadLanguages } from '../../store'
import { ScreenFrame, useApp } from '../app'
import { Button, Header, Message, SeriesCard, Spinner, TextField, errorText } from '../components'
import { langMatches, langName } from '../langs'

const PARALLEL = 3

interface SourceResult {
  source: Source
  state: 'waiting' | 'loading' | 'done' | 'error'
  series: Series[]
  error?: string
}

export function GlobalSearch(props: { active: boolean; query: string }) {
  const { manga, nav } = useApp()
  const [query, setQuery] = useState(props.query)
  const [submitted, setSubmitted] = useState(props.query)
  const [results, setResults] = useState<SourceResult[] | null>(null)
  const [error, setError] = useState('')
  const gen = useRef(0)

  useEffect(() => {
    const g = ++gen.current
    setResults(null)
    setError('')
    const langs = loadLanguages()
    manga.sources().then((all) => {
      if (g !== gen.current) return
      const list: SourceResult[] = all
        .filter((s) => langMatches(s.lang, langs))
        .map((source) => ({ source, state: 'waiting' as const, series: [] }))
      let current = list
      setResults(current)
      const update = (i: number, patch: Partial<SourceResult>) => {
        if (g !== gen.current) return
        current = current.slice()
        current[i] = Object.assign({}, current[i], patch)
        setResults(current)
      }
      let next = 0
      const worker = (): Promise<void> => {
        const i = next++
        if (i >= list.length || g !== gen.current) return Promise.resolve()
        update(i, { state: 'loading' })
        return manga.browse(list[i].source.id, 'search', 1, submitted).then(
          (r) => update(i, { state: 'done', series: r.series }),
          (e) => update(i, { state: 'error', error: errorText(e) }),
        ).then(worker)
      }
      for (let k = 0; k < PARALLEL; k++) worker()
    }, (e) => setError(errorText(e)))
  }, [manga, submitted])

  // Sources with results first, then the ones still working, then empty / failed.
  const rank = (r: SourceResult) => (r.series.length ? 0 : r.state === 'loading' || r.state === 'waiting' ? 1 : 2)
  const sorted = results ? results.slice().sort((a, b) => rank(a) - rank(b)) : null

  return (
    <ScreenFrame active={props.active}>
      <Header back title="Global search" />
      <div class="toolbar">
        <TextField value={query} onInput={setQuery} onSubmit={() => setSubmitted(query)} placeholder="Search all sources" icon="search" type="search" />
        <Button primary onClick={() => setSubmitted(query)}>Search</Button>
      </div>
      <div class="page" data-vscroll="">
        {error ? <Message text={error} /> : null}
        {!sorted && !error ? <Spinner /> : null}
        {sorted && !sorted.length ? <Message text="No sources in the picked languages." /> : null}
        {sorted ? sorted.map((r, ri) => (
          <section class="shelf" key={r.source.id}>
            <h3 class="shelf-title" data-f="" tabIndex={-1}
              onClick={() => nav.push({ name: 'source', id: r.source.id, query: submitted })}>
              {r.source.name} <span class="shelf-sub">{langName(r.source.lang)}</span>
              {r.state === 'loading' ? <span class="spinner spinner-sm" /> : null}
            </h3>
            {r.state === 'error' ? <p class="hint">{r.error}</p> : null}
            {r.state === 'done' && !r.series.length ? <p class="hint">No results</p> : null}
            {r.series.length ? (
              <div class="shelf-row" data-hscroll="">
                {r.series.map((s, i) => (
                  <SeriesCard key={s.id} series={s} inLibrary={s.inLibrary} first={ri === 0 && i === 0}
                    onSelect={() => nav.push({ name: 'series', id: s.id })} />
                ))}
              </div>
            ) : null}
          </section>
        )) : null}
      </div>
    </ScreenFrame>
  )
}
