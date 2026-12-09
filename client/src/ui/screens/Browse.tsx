// The Search tab (was Browse): Sources (search all of them, a language filter, open one to browse
// it) and Extensions (installed, updates, available; install / update / uninstall; extension stores).

import { useEffect, useRef, useState } from 'preact/hooks'
import type { Extension, Source } from '../../api/types'
import { loadLanguages, saveLanguages } from '../../store'
import { useApp } from '../app'
import { usePullRefresh } from '../transit/src/use-pull-refresh'
import {
  Button, ChipTabs, Header, Loader, Message, Row, Sheet, TextField, Toggle, errorText, useAsync,
} from '../components'
import { onExtensionsRequest, takeExtensionsRequest } from '../browse-intent'
import { langMatches, langName, sortLangs } from '../langs'

type BrowseTab = 'sources' | 'extensions'

export function BrowseScreen() {
  const [tab, setTab] = useState<BrowseTab>(() => (takeExtensionsRequest() ? 'extensions' : 'sources'))
  useEffect(() => onExtensionsRequest(() => { if (takeExtensionsRequest()) setTab('extensions') }), [])
  const [langs, setLangsState] = useState<string[]>(loadLanguages)
  const [langSheet, setLangSheet] = useState(false)
  const setLangs = (l: string[]) => {
    saveLanguages(l)
    setLangsState(l)
  }
  return (
    <div class="tab-screen">
      <Header title="Search">
        <Button class="btn-icon btn-ghost" icon="globe" label="Languages" onClick={() => setLangSheet(true)} />
      </Header>
      <ChipTabs
        items={[{ id: 'sources' as BrowseTab, label: 'Sources' }, { id: 'extensions' as BrowseTab, label: 'Extensions' }]}
        current={tab}
        onSelect={setTab}
        fkPrefix="browse-"
      />
      {tab === 'sources'
        ? <SourcesTab langs={langs} />
        : <ExtensionsTab langs={langs} />}
      {langSheet ? <LanguageSheet picked={langs} onChange={setLangs} onClose={() => setLangSheet(false)} /> : null}
    </div>
  )
}

function SourcesTab(props: { langs: string[] }) {
  const { manga, nav } = useApp()
  const sources = useAsync(() => manga.sources(), [manga])
  const [query, setQuery] = useState('')
  const search = () => { if (query.trim()) nav.push({ name: 'search', query: query.trim() }) }
  const page = useRef<HTMLDivElement>(null)
  usePullRefresh(page, sources.reload)

  return (
    <div class="page" data-vscroll="" ref={page}>
      <div class="toolbar">
        <TextField value={query} onInput={setQuery} onSubmit={search} placeholder="Search all sources" icon="search" type="search" first />
        <Button primary onClick={search}>Search</Button>
      </div>
      <Loader state={sources}>
        {(list) => {
          const shown = list.filter((s) => langMatches(s.lang, props.langs))
          if (!list.length) {
            return <Message icon="extension" title="No sources yet" text="Install an extension in the Extensions tab." />
          }
          const byLang: { [l: string]: Source[] } = {}
          shown.forEach((s) => { (byLang[s.lang] = byLang[s.lang] || []).push(s) })
          return (
            <div class="list">
              {sortLangs(Object.keys(byLang), props.langs).map((l) => (
                <section key={l}>
                  <h3 class="list-day">{langName(l)}</h3>
                  {byLang[l].sort((a, b) => a.name.localeCompare(b.name)).map((s) => (
                    <div class="item" key={s.id}>
                      <div class="item-main" data-f="" tabIndex={-1} onClick={() => nav.push({ name: 'source', id: s.id })}>
                        <img class="item-icon" src={manga.imageUrl(s.iconPath)} alt="" />
                        <div class="item-text">
                          <div class="item-title">{s.name}</div>
                          <div class="item-sub">{langName(s.lang)}{s.contentWarning === 'nsfw' ? ' · 18+' : ''}</div>
                        </div>
                      </div>
                      {s.supportsLatest
                        ? <Button class="btn-sm btn-ghost" onClick={() => nav.push({ name: 'source', id: s.id, latest: true })}>Latest</Button>
                        : null}
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )
        }}
      </Loader>
    </div>
  )
}

function ExtensionsTab(props: { langs: string[] }) {
  const { manga, toast } = useApp()
  const [refresh, setRefresh] = useState(1)
  // The first load asks Suwayomi to fetch the store indexes; later loads reuse them.
  const list = useAsync(() => manga.extensions(refresh > 0), [manga, refresh])
  const [busy, setBusy] = useState<{ [pkg: string]: string }>({})
  const [query, setQuery] = useState('')
  const [stores, setStores] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  usePullRefresh(page, list.reload, { enabled: !stores })

  const act = (e: Extension, what: 'install' | 'update' | 'uninstall') => {
    setBusy(Object.assign({}, busy, { [e.pkgName]: what }))
    const call = what === 'install' ? manga.installExtension(e.pkgName)
      : what === 'update' ? manga.updateExtension(e.pkgName) : manga.uninstallExtension(e.pkgName)
    call.then(
      () => { toast(e.name + (what === 'uninstall' ? ' removed' : what === 'update' ? ' updated' : ' installed')); setRefresh(0); list.reload() },
      (err) => toast(errorText(err)),
    ).then(() => setBusy((b) => { const n = Object.assign({}, b); delete n[e.pkgName]; return n }))
  }

  const row = (e: Extension) => (
    <div class="item" key={e.pkgName}>
      <div class="item-main" data-f="" tabIndex={-1} onClick={() => undefined}>
        <img class="item-icon" src={manga.imageUrl(e.iconPath)} alt="" />
        <div class="item-text">
          <div class="item-title">{e.name}</div>
          <div class="item-sub">
            {langName(e.lang)} · {e.versionName}
            {e.contentWarning === 'nsfw' ? ' · 18+' : ''}
            {e.isObsolete ? ' · obsolete' : ''}
          </div>
        </div>
      </div>
      {busy[e.pkgName]
        ? <span class="item-flag is-busy"><span class="spinner spinner-sm" /></span>
        : e.hasUpdate
          ? <Button class="btn-sm" primary onClick={() => act(e, 'update')}>Update</Button>
          : e.isInstalled
            ? <Button class="btn-sm btn-ghost" onClick={() => act(e, 'uninstall')}>Uninstall</Button>
            : <Button class="btn-sm" onClick={() => act(e, 'install')}>Install</Button>}
    </div>
  )

  return (
    <div class="page" data-vscroll="" ref={page}>
      <div class="toolbar">
        <TextField value={query} onInput={setQuery} placeholder="Filter extensions" icon="search" first />
        <Button class="btn-icon btn-ghost" icon="refresh" label="Check for updates" onClick={() => { setRefresh(refresh + 1) }} />
        <Button class="btn-sm btn-ghost" icon="extension" onClick={() => setStores(true)}>Repos</Button>
      </div>
      <Loader state={list}>
        {(all) => {
          const q = query.trim().toLowerCase()
          const shown = all.filter((e) => (!q || e.name.toLowerCase().indexOf(q) >= 0) &&
            (e.isInstalled || langMatches(e.lang, props.langs)))
          const updates = shown.filter((e) => e.hasUpdate)
          const installed = shown.filter((e) => e.isInstalled && !e.hasUpdate)
          const available = shown.filter((e) => !e.isInstalled)
          if (!all.length) {
            return (
              <Message icon="extension" title="No extensions" text="Add an extension repo first.">
                <Button primary first icon="plus" onClick={() => setStores(true)}>Add repo</Button>
              </Message>
            )
          }
          const by = (a: Extension, b: Extension) => a.name.localeCompare(b.name)
          return (
            <div class="list">
              {updates.length ? <h3 class="list-day">Updates ({updates.length})</h3> : null}
              {updates.sort(by).map(row)}
              {installed.length ? <h3 class="list-day">Installed</h3> : null}
              {installed.sort(by).map(row)}
              {available.length ? <h3 class="list-day">Available</h3> : null}
              {available.sort(by).slice(0, q ? 400 : 150).map(row)}
              {!q && available.length > 150
                ? <p class="hint">{available.length - 150} more: filter by name or pick languages to see them.</p>
                : null}
            </div>
          )
        }}
      </Loader>
      {stores ? <StoresSheet onClose={() => { setStores(false); setRefresh(refresh + 1) }} /> : null}
    </div>
  )
}

// index.min.json is now a stub ("Update to Mihon 0.20.1+"); the protobuf index is the real one.
export const KEIYOUSHI = 'https://github.com/keiyoushi/extensions/raw/repo/index.pb'
const KEIYOUSHI_LEGACY = 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json'

/** True when a repo URL already is Keiyoushi (either index URL, or any other keiyoushi URL). */
export function isKeiyoushi(indexUrl: string): boolean {
  return indexUrl === KEIYOUSHI || indexUrl === KEIYOUSHI_LEGACY || /keiyoushi/i.test(indexUrl)
}

/** Extension stores (repos), e.g. Keiyoushi. Shared by Browse and Settings. */
export function StoresSheet(props: { onClose: () => void }) {
  const { manga, toast } = useApp()
  const stores = useAsync(() => manga.extensionStores(), [manga])
  const [url, setUrl] = useState('')
  const add = (u: string) => {
    if (!u.trim()) return
    manga.addExtensionStore(u.trim()).then(() => { setUrl(''); stores.reload() }, (e) => toast(errorText(e)))
  }
  return (
    <Sheet title="Extension repos" onClose={props.onClose}>
      <Loader state={stores}>
        {(list) => (
          <div>
            {list.length === 0 ? <p class="hint">No repos yet.</p> : null}
            {list.map((s, i) => (
              <Row
                key={s.indexUrl}
                first={i === 0}
                label={s.name + (s.badge ? ' (' + s.badge + ')' : '')}
                sub={s.indexUrl}
                subClass="no-liga"
                end="Remove"
                danger
                onClick={() => manga.removeExtensionStore(s.indexUrl).then(stores.reload, (e) => toast(errorText(e)))}
              />
            ))}
            {!list.some((s) => isKeiyoushi(s.indexUrl))
              ? <Row label="Add Keiyoushi" sub={KEIYOUSHI} subClass="no-liga" icon="plus" onClick={() => add(KEIYOUSHI)} />
              : null}
          </div>
        )}
      </Loader>
      <div class="toolbar">
        <TextField value={url} onInput={setUrl} onSubmit={() => add(url)} placeholder="https://…/index.min.json" type="url" />
        <Button onClick={() => add(url)}>Add</Button>
      </div>
    </Sheet>
  )
}

function LanguageSheet(props: { picked: string[]; onChange: (l: string[]) => void; onClose: () => void }) {
  const { manga } = useApp()
  const all = useAsync(() => manga.extensions(false).then((ex) => sortLangs(ex.map((e) => e.lang), props.picked)), [manga])
  const toggle = (l: string) => {
    const i = props.picked.indexOf(l)
    props.onChange(i >= 0 ? props.picked.filter((x) => x !== l) : props.picked.concat([l]))
  }
  return (
    <Sheet title="Languages" onClose={props.onClose}>
      <Row first label="All languages" end={<Toggle on={!props.picked.length} />} onClick={() => props.onChange([])} />
      <Loader state={all}>
        {(langs) => (
          <div>
            {langs.filter((l) => l !== 'all').map((l) => (
              <Row key={l} label={langName(l)} sub={l} subClass="no-liga" end={<Toggle on={props.picked.indexOf(l) >= 0} />} onClick={() => toggle(l)} />

            ))}
          </div>
        )}
      </Loader>
    </Sheet>
  )
}
