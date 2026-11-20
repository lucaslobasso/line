// Settings ("More"): server, profile, reader defaults, categories, extension repos and the
// Komikku / Tachiyomi backup import.

import { useEffect, useRef, useState } from 'preact/hooks'
import { normalizeServer } from '../../api/server'
import type { ImportStatus, Profile } from '../../api/types'
import { isTizen, isWindowsApp } from '../../platform'
import { MODE_LABEL, READER_MODES } from '../../reader/paging'
import type { ReaderPrefs } from '../../store'
import { probeServer, useApp, VERSION } from '../app'
import { Button, Choice, Header, Loader, Row, Sheet, TextField, Toggle, errorText, useAsync } from '../components'
import { StoresSheet } from './Browse'
import { OfflineSection } from './Offline'

const PROFILE_COLORS = ['#e9a53f', '#6cc68a', '#5aa9e6', '#e5675a', '#b48ee8', '#e98fc2']

export function SettingsScreen() {
  const ctx = useApp()
  const { manga, prefs, setPrefs, server, setServer, companionOk, toast } = ctx
  const version = useAsync(() => manga.serverVersion(), [manga])
  const [address, setAddress] = useState(server)
  const [status, setStatus] = useState('')
  const [sheet, setSheet] = useState<'repos' | 'profiles' | 'categories' | null>(null)
  // Profile names for the Profile row (the id alone is a random hex string).
  const profiles = useAsync(() => (companionOk ? ctx.companion.profiles() : Promise.resolve([] as Profile[])), [ctx.companion, companionOk, sheet])
  const profileName = (profiles.data || []).filter((p) => p.id === ctx.profile).map((p) => p.name)[0] || ctx.profile

  const useServer = () => {
    const url = normalizeServer(address)
    if (!url) return
    setStatus('Checking ' + url + '…')
    probeServer(url).then((p) => {
      if (p.manga || p.companion) setServer(url)
      else setStatus(p.error || 'No answer')
    })
  }

  const set = (patch: Partial<ReaderPrefs>) => setPrefs(Object.assign({}, prefs, patch))

  // Without the server the downloads are the point of this screen, so they come first.
  const offline = (
    <div>
      <h3 class="sheet-section">Offline</h3>
      <OfflineSection />
    </div>
  )

  return (
    <div class="tab-screen">
      <Header title="More" />
      <div class="page settings" data-vscroll="">
        {!isTizen && !companionOk ? offline : null}
        <h3 class="sheet-section">Server</h3>
        <p class="hint">
          {server ? <span>Connected to <span class="no-liga">{server}</span></span> : 'Using the server this page came from'}
          {' · '}{companionOk ? 'Line server OK' : 'Line server not answering (books off)'}
          {' · '}{version.data ? 'Suwayomi ' + version.data : version.error ? 'Suwayomi unreachable' : '…'}
        </p>
        {!isWindowsApp ? (
          <div class="toolbar">
            <TextField value={address} onInput={setAddress} onSubmit={useServer} placeholder="192.168.1.20:7337" type="url" icon="server" first />
            <Button primary onClick={useServer}>Use this server</Button>
            {server && !isTizen ? <Button onClick={() => setServer(null)}>Use this page's server</Button> : null}
          </div>
        ) : <p class="hint">The Windows app's server is set in line.json next to the app.</p>}
        {status ? <p class="hint">{status}</p> : null}

        <h3 class="sheet-section">Profile</h3>
        <Row icon="user" label="Profile" sub="Book progress is kept per profile" end={profileName}
          onClick={() => (companionOk ? setSheet('profiles') : toast('Profiles need the Line server'))} />

        <h3 class="sheet-section">Reader</h3>
        <Choice label="Default reading mode" value={prefs.defaultMode}
          options={READER_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          onChange={(v) => set({ defaultMode: v })} />
        <Choice label="Page fit" value={prefs.fit}
          options={[{ value: 'screen', label: 'Fit screen' }, { value: 'width', label: 'Fit width' }]}
          onChange={(v) => set({ fit: v })} />
        <Choice label="Pages to preload" value={prefs.preload}
          options={[2, 4, 6, 10].map((n) => ({ value: n, label: String(n) }))}
          onChange={(v) => set({ preload: v })} />
        <Row label="Double page: cover alone" end={<Toggle on={prefs.coverAlone} />} onClick={() => set({ coverAlone: !prefs.coverAlone })} />
        <Row label="Show page number" end={<Toggle on={prefs.pageNumber} />} onClick={() => set({ pageNumber: !prefs.pageNumber })} />

        <h3 class="sheet-section">Library</h3>
        <Row icon="library" label="Categories" onClick={() => setSheet('categories')} />
        <Row icon="extension" label="Extension repos" onClick={() => setSheet('repos')} />

        {!isTizen && companionOk ? offline : null}

        <h3 class="sheet-section">Backup</h3>
        <ImportBackup />

        <h3 class="sheet-section">About</h3>
        <p class="hint tnum">Line {VERSION}</p>
      </div>
      {sheet === 'repos' ? <StoresSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'profiles' ? <ProfileSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'categories' ? <CategoriesSheet onClose={() => setSheet(null)} /> : null}
    </div>
  )
}

/** Komikku / Mihon / Tachiyomi .tachibk restore through the Line server, with progress. */
function ImportBackup() {
  const { companion, companionOk, toast } = useApp()
  const input = useRef<HTMLInputElement>(null)
  const [job, setJob] = useState<{ id: string; status: ImportStatus } | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const poll = (id: string) => {
    companion.importStatus(id).then((s) => {
      setJob({ id, status: s })
      if (s.state === 'pending' || s.state === 'running') timer.current = window.setTimeout(() => poll(id), 1000)
      else toast(s.state === 'success' ? 'Backup restored' : 'Restore failed' + (s.message ? ': ' + s.message : ''))
    }, (e) => toast(errorText(e)))
  }

  const onFile = () => {
    const f = input.current && input.current.files && input.current.files[0]
    if (!f) return
    setJob({ id: '', status: { state: 'pending', message: 'Uploading ' + f.name } })
    companion.importTachibk(f).then((r) => poll(r.jobId), (e) => {
      setJob(null)
      toast(errorText(e))
    })
    input.current!.value = ''
  }

  if (isTizen) return <p class="hint">Import backups from the tablet or a computer.</p>
  const s = job && job.status
  const pct = s && typeof s.progress === 'number' ? Math.round(s.progress * 100) : null
  return (
    <div>
      <Row icon="upload" label="Import Komikku / Tachiyomi backup" sub=".tachibk or .proto.gz: library, categories, read state"
        onClick={() => (companionOk ? input.current && input.current.click() : toast('Import needs the Line server'))} />
      <input ref={input} type="file" accept=".tachibk,.gz,.proto.gz" style={{ display: 'none' }} onChange={onFile} />
      {s ? (
        <div class="import">
          <p class="hint">{s.state}{pct != null ? ' · ' + pct + '%' : ''}{s.message ? ' · ' + s.message : ''}</p>
          {pct != null ? <div class="progress"><div class="progress-fill" style={{ width: pct + '%' }} /></div> : null}

        </div>
      ) : null}
    </div>
  )
}

function ProfileSheet(props: { onClose: () => void }) {
  const { companion, profile, setProfile, toast } = useApp()
  const list = useAsync(() => companion.profiles(), [companion])
  const [name, setName] = useState('')
  const add = () => {
    if (!name.trim()) return
    const color = PROFILE_COLORS[(list.data ? list.data.length : 0) % PROFILE_COLORS.length]
    companion.createProfile(name.trim(), color).then((p) => { setName(''); setProfile(p.id); list.reload() }, (e) => toast(errorText(e)))
  }
  return (
    <Sheet title="Profiles" onClose={props.onClose}>
      <Loader state={list}>
        {(ps: Profile[]) => (
          <div>
            {ps.map((p, i) => (
              <Row key={p.id} first={i === 0} current={p.id === profile}
                label={<span><span class="dot" style={{ background: p.color }} />{p.name}</span>}
                end={p.id === profile ? 'Active' : ''}
                onClick={() => { setProfile(p.id); props.onClose() }} />
            ))}
          </div>
        )}
      </Loader>
      <div class="toolbar">
        <TextField value={name} onInput={setName} onSubmit={add} placeholder="New profile name" />
        <Button onClick={add}>Add</Button>
      </div>
    </Sheet>
  )
}

function CategoriesSheet(props: { onClose: () => void }) {
  const { manga, toast } = useApp()
  const cats = useAsync(() => manga.categories(), [manga])
  const [name, setName] = useState('')
  const add = () => {
    if (!name.trim()) return
    manga.createCategory(name.trim()).then(() => { setName(''); cats.reload() }, (e) => toast(errorText(e)))
  }
  return (
    <Sheet title="Categories" onClose={props.onClose}>
      <Loader state={cats}>
        {(cs) => (
          <div>
            {cs.filter((c) => !c.isDefault).map((c, i) => <Row key={c.id} first={i === 0} label={c.name} onClick={() => undefined} />)}
            {!cs.some((c) => !c.isDefault) ? <p class="hint">Only the Default category so far.</p> : null}
          </div>
        )}
      </Loader>
      <div class="toolbar">
        <TextField value={name} onInput={setName} onSubmit={add} placeholder="New category" />
        <Button onClick={add}>Add</Button>
      </div>
    </Sheet>
  )
}
