// Settings (the "More" tab before 0.3.2): split into sections (Profile, Server, Reader, Manga,
// Categories, Offline, Backup, About). Wide screens and the TV show the section list on the left
// and the section on the right; on a phone the list pushes the section. Profile comes first: the
// profile switch moved here from the nav.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { createAuthClient } from '../transit/src/auth/auth'
import { deviceKey } from '../transit/src/shell/shell'
import { AccountPanel, UsersPanel } from '../auth-ui'
import { normalizeServer } from '../../api/server'
import { restoreExtensionLines } from '../../api/restore-extensions'
import type { ImportStatus, Profile } from '../../api/types'
import { isTizen, isWindowsApp } from '../../platform'
import { MODE_LABEL, READER_MODES } from '../../reader/paging'
import { BACKGROUNDS, BACKGROUND_LABEL, FITS, FIT_LABEL, PRELOADS } from '../../reader/reader-prefs'
import type { ReaderPrefs } from '../../store'
import { probeServer, useApp, useKeys } from '../app'
import type { IconName } from '../components'
import { Button, Header, Icon, Loader, RangeSlider, Row, TextField, Toggle, errorText, useAsync } from '../components'
import { PickerRow } from '../pickers'
import { fullscreenSupported } from '../../fullscreen'
import { DIM_STEPS, WARMTH_STEPS, dimToStep, kelvinFor, stepToDim, stepToWarmth, timeOptions, warmthToStep } from '../../nightlight'
import type { NightMode } from '../../nightlight'
import { useNight } from '../nightlight'
import { useWide } from '../wide'
import { AboutSection } from './About'
import { StoresSheet } from './Browse'
import { CategoriesSection } from './SettingsCategories'
import { OfflineSection } from './Offline'

const PROFILE_COLORS = ['#e9a53f', '#6cc68a', '#5aa9e6', '#e5675a', '#b48ee8', '#e98fc2']

export type SectionId = 'server' | 'profile' | 'reader' | 'nightlight' | 'library' | 'categories' | 'offline' | 'backup' | 'about'

const SECTIONS: { id: SectionId; label: string; icon: IconName }[] = [
  { id: 'profile', label: 'Profile', icon: 'user' },
  { id: 'server', label: 'Server', icon: 'server' },
  { id: 'reader', label: 'Reader', icon: 'layout' },
  { id: 'nightlight', label: 'Night light', icon: 'brightness' },
  { id: 'library', label: 'Manga', icon: 'library' },
  { id: 'categories', label: 'Categories', icon: 'tag' },
  { id: 'offline', label: 'Offline', icon: 'offline' },
  { id: 'backup', label: 'Backup', icon: 'upload' },
  { id: 'about', label: 'About', icon: 'info' },
]

/** The section order: without the Line server the downloads are the point, so Offline comes first. */
export function orderSections(companionOk: boolean, tizen: boolean): typeof SECTIONS {
  if (companionOk || tizen) return SECTIONS
  return SECTIONS.filter((s) => s.id === 'offline').concat(SECTIONS.filter((s) => s.id !== 'offline'))
}

export function SettingsScreen(props: { active: boolean }) {
  const ctx = useApp()
  const { companionOk, prefs, server } = ctx
  const wide = useWide()
  const sections = orderSections(companionOk, isTizen)
  const [picked, setPicked] = useState<SectionId | null>(null)
  const [sheet, setSheet] = useState<'repos' | null>(null)
  const current: SectionId | null = wide ? picked || sections[0].id : picked
  const profiles = useAsync(() => (companionOk ? ctx.companion.profiles() : Promise.resolve([] as Profile[])), [ctx.companion, companionOk, sheet])
  const profileName = (profiles.data || []).filter((p) => p.id === ctx.profile).map((p) => p.name)[0] || ctx.profile

  // Back from a section returns to the list (phone only; wide shows both).
  useKeys((a) => {
    if (a === 'back' && !wide && picked && !sheet) {
      setPicked(null)
      return true
    }
    return false
  }, props.active && !wide && !!picked)

  const summary = (id: SectionId): string => {
    switch (id) {
      case 'server': return server ? server.replace(/^https?:\/\//, '') : 'This page\'s server'
      case 'profile': return companionOk ? profileName : 'Needs the Line server'
      case 'reader': return MODE_LABEL[prefs.defaultMode]
      case 'library': return 'Categories, extension repos'
      case 'categories': return 'Order, rename, delete'
      case 'offline': return 'On this device'
      case 'backup': return 'Komikku / Tachiyomi import'
      default: return ''
    }
  }

  const list = (
    <div class="settings-list">
      {sections.map((s, i) => (
        <Row key={s.id} first={i === 0} icon={s.icon} label={s.label} sub={summary(s.id)} subClass={s.id === 'server' ? 'no-liga' : undefined}
          current={wide && current === s.id}
          end={wide ? '' : <Icon name="chevron-right" />}
          onClick={() => setPicked(s.id)} />
      ))}
    </div>
  )

  const body = current ? (
    <SectionBody id={current} setSheet={setSheet} goto={setPicked} active={props.active} />
  ) : null

  const title = current ? SECTIONS.filter((s) => s.id === current)[0].label : 'Settings'
  return (
    <div class="tab-screen">
      {!wide && current ? (
        <header class="header">
          <Button class="btn-icon btn-ghost header-back" icon="chevron-left" label="Back to settings" onClick={() => setPicked(null)} />
          <div class="header-title"><h1 class="header-h header-h-sub">{title}</h1></div>
        </header>
      ) : <Header title="Settings" />}
      {wide ? (
        <div class="settings-split">
          <div class="settings-nav" data-vscroll="">{list}</div>
          <div class="settings-pane page settings" data-vscroll="" key={current || ''}>
            <h2 class="settings-title">{title}</h2>
            {body}
          </div>
        </div>
      ) : (
        <div class="page settings" data-vscroll="">{current ? body : list}</div>
      )}
      {sheet === 'repos' ? <StoresSheet onClose={() => setSheet(null)} /> : null}
    </div>
  )
}

function SectionBody(props: {
  id: SectionId
  setSheet: (s: 'repos') => void
  goto: (id: SectionId) => void
  active: boolean
}) {
  switch (props.id) {
    case 'server': return <ServerSection />
    case 'profile': return <ProfileSection />
    case 'reader': return <ReaderSection />
    case 'nightlight': return <NightLightSection active={props.active} />
    case 'library':
      return (
        <div>
          <Row first icon="tag" label="Categories" sub="Order, rename and delete" onClick={() => props.goto('categories')} />
          <Row icon="extension" label="Extension repos" sub="Where Search > Extensions finds them" onClick={() => props.setSheet('repos')} />
        </div>
      )
    case 'categories': return <CategoriesSection />
    case 'offline': return <OfflineSection />
    case 'backup': return <ImportBackup />
    default: return <AboutSection />
  }
}

function ServerSection() {
  const { manga, server, setServer, companionOk } = useApp()
  const version = useAsync(() => manga.serverVersion(), [manga])
  const [address, setAddress] = useState(server)
  const [status, setStatus] = useState('')
  const useServer = () => {
    const url = normalizeServer(address)
    if (!url) return
    setStatus('Checking ' + url + '…')
    probeServer(url).then((p) => {
      if (p.manga || p.companion) setServer(url)
      else setStatus(p.error || 'No answer')
    })
  }
  return (
    <div>
      <p class="hint">
        {server ? <span>Connected to <span class="no-liga">{server}</span></span> : 'Using the server this page came from'}
        {' · '}{companionOk ? 'Line server OK' : 'Line server not answering (books off)'}
        {' · '}{version.data ? 'Suwayomi ' + version.data : version.error ? 'Suwayomi unreachable' : '…'}
      </p>
      {!isWindowsApp ? (
        <div class="toolbar">
          <TextField class="no-liga" value={address} onInput={setAddress} onSubmit={useServer} placeholder="192.168.1.20:7337" type="url" icon="server" first />
          <Button primary onClick={useServer}>Use this server</Button>
          {server && !isTizen ? <Button onClick={() => setServer(null)}>Use this page's server</Button> : null}
        </div>
      ) : <p class="hint">The Windows app's server is set in line.json next to the app.</p>}
      {status ? <p class="hint">{status}</p> : null}
    </div>
  )
}

/** The profile switch (book progress is kept per profile): pick one, or add one. */
function ProfileSection() {
  const { companion, companionOk, profile, setProfile, toast } = useApp()
  const list = useAsync(() => (companionOk ? companion.profiles() : Promise.resolve([] as Profile[])), [companion, companionOk])
  const [name, setName] = useState('')
  if (!companionOk) return <p class="hint">Profiles need the Line server; it did not answer.</p>
  const add = () => {
    if (!name.trim()) return
    const color = PROFILE_COLORS[(list.data ? list.data.length : 0) % PROFILE_COLORS.length]
    companion.createProfile(name.trim(), color).then((p) => { setName(''); setProfile(p.id); list.reload() }, (e) => toast(errorText(e)))
  }
  return (
    <div>
      <Loader state={list}>
        {(ps: Profile[]) => (
          <div>
            {ps.map((p, i) => (
              <Row key={p.id} first={i === 0} current={p.id === profile}
                label={<span><span class="dot" style={{ background: p.color }} />{p.name}</span>}
                end={p.id === profile ? 'Active' : ''}
                onClick={() => setProfile(p.id)} />
            ))}
          </div>
        )}
      </Loader>
      <div class="toolbar">
        <TextField value={name} onInput={setName} onSubmit={add} placeholder="New profile name" />
        <Button onClick={add}>Add</Button>
      </div>
      <p class="hint">Book progress is kept per profile. A profile is not a sign-in: the PIN below decides who may open Line.</p>
      <AccessPanels />
    </div>
  )
}

/** The shared transit PIN gate: who is signed in, and the users of every transit app. */
function AccessPanels() {
  const { server } = useApp()
  const client = useMemo(() => createAuthClient(server, deviceKey()), [server])
  return (
    <div>
      <AccountPanel client={client} />
      <UsersPanel client={client} />
    </div>
  )
}

const NIGHT_MODES: { value: NightMode; label: string }[] = [
  { value: 'off', label: 'Off' }, { value: 'on', label: 'Always on' }, { value: 'schedule', label: 'Scheduled' },
]

function NightLightSection(props: { active: boolean }) {
  const { night, setNight, setPreview } = useNight()
  // While this section is open (and Settings is the visible tab) the overlay previews the strength,
  // even when the night light is off. Visited tabs stay mounted, hence the `active` gate.
  useEffect(() => {
    setPreview(props.active)
    return () => setPreview(false)
  }, [props.active])
  const times = timeOptions()
  const set = (patch: Partial<typeof night>) => setNight(Object.assign({}, night, patch))
  return (
    <div>
      <PickerRow first label="Night light" title="Night light" value={night.mode} options={NIGHT_MODES}
        onChange={(v) => set({ mode: v })} />
      {night.mode === 'schedule' ? (
        <div>
          <PickerRow label="From" title="From" value={night.from} options={times} onChange={(v) => set({ from: v })} />
          <PickerRow label="To" title="To" value={night.to} options={times} onChange={(v) => set({ to: v })} />
        </div>
      ) : null}
      <h3 class="sheet-section">Strength</h3>
      <div class="rs-slider">
        <Icon name="brightness" />
        <RangeSlider label="Strength" fk="nl-warmth" value={warmthToStep(night.warmth)} max={WARMTH_STEPS}
          onSeek={(v) => set({ warmth: stepToWarmth(v) })} />
        <span class="rs-value tnum" title={Math.round(kelvinFor(night.warmth)) + ' K'}>{night.warmth}%</span>
      </div>
      <h3 class="sheet-section">Dimming</h3>
      <div class="rs-slider">
        <Icon name="brightness" />
        <RangeSlider label="Dimming" fk="nl-dim" value={dimToStep(night.dim)} max={DIM_STEPS}
          onSeek={(v) => set({ dim: stepToDim(v) })} />
        <span class="rs-value tnum">{night.dim}%</span>
      </div>
      <p class="hint">Shared by every device. In the reader, the moon button (or N, or the yellow key on the TV remote) flips it for this session.</p>
    </div>
  )
}

function ReaderSection() {
  const { prefs, setPrefs } = useApp()
  const set = (patch: Partial<ReaderPrefs>) => setPrefs(Object.assign({}, prefs, patch))
  const brightness = [100, 90, 80, 70, 60, 50, 40, 30, 20].map((n) => ({ value: n, label: n + '%' }))
  if (!brightness.some((o) => o.value === prefs.brightness)) brightness.push({ value: prefs.brightness, label: prefs.brightness + '%' })
  return (
    <div>
      <PickerRow first label="Default reading mode" title="Reading mode" value={prefs.defaultMode}
        options={READER_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))}
        onChange={(v) => set({ defaultMode: v })} />
      <PickerRow label="Page fit" value={prefs.fit}
        options={FITS.map((f) => ({ value: f, label: FIT_LABEL[f] }))}
        onChange={(v) => set({ fit: v })} />
      <PickerRow label="Background" value={prefs.background}
        options={BACKGROUNDS.map((b) => ({ value: b, label: BACKGROUND_LABEL[b] }))}
        onChange={(v) => set({ background: v })} />
      <PickerRow label="Brightness" value={prefs.brightness} options={brightness.sort((x, y) => y.value - x.value)}
        onChange={(v) => set({ brightness: v })} />
      <PickerRow label="Pages to preload" value={prefs.preload}
        options={PRELOADS.map((n) => ({ value: n, label: String(n) }))}
        onChange={(v) => set({ preload: v })} />
      <Row label="Double page: cover alone" end={<Toggle on={prefs.coverAlone} />} onClick={() => set({ coverAlone: !prefs.coverAlone })} />
      <Row label="Show page number" end={<Toggle on={prefs.pageNumber} />} onClick={() => set({ pageNumber: !prefs.pageNumber })} />
      <Row label="Swap tap zones" sub="Left taps go to the next page" end={<Toggle on={prefs.invertTaps} />} onClick={() => set({ invertTaps: !prefs.invertTaps })} />
      {fullscreenSupported ? (
        <Row label="Read fullscreen" end={<Toggle on={prefs.fullscreen} />} onClick={() => set({ fullscreen: !prefs.fullscreen })} />
      ) : null}
      <Row label="Keep the screen on" end={<Toggle on={prefs.keepAwake} />} onClick={() => set({ keepAwake: !prefs.keepAwake })} />
      <p class="hint">These apply to every series; change one series from the reader's own settings.</p>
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
      <Row first icon="upload" label="Import Komikku / Tachiyomi backup" sub=".tachibk or .proto.gz: library, categories, read state"
        onClick={() => (companionOk ? input.current && input.current.click() : toast('Import needs the Line server'))} />
      <input ref={input} type="file" accept=".tachibk,.gz,.proto.gz" style={{ display: 'none' }} onChange={onFile} />
      {s ? (
        <div class="import">
          <p class="hint">{s.state}{pct != null ? ' · ' + pct + '%' : ''}{s.message ? ' · ' + s.message : ''}</p>
          {restoreExtensionLines(s).map((l) => <p class="hint" key={l}>{l}</p>)}
          {pct != null ? <div class="progress"><div class="progress-fill" style={{ width: pct + '%' }} /></div> : null}
        </div>
      ) : null}
    </div>
  )
}
