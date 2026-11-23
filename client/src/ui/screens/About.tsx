// Settings > About: the app, its version and build, where the code lives, and what it is built on.

import { isTizen } from '../../platform'
import { BUILD, VERSION } from '../../version'
import { useApp } from '../app'
import { Row, useAsync } from '../components'
import { TvAppPanel } from '../update'
import markSvg from '../transit/mark.svg?raw'

export const REPO_URL = 'https://github.com/lucaslobasso/line'

export const LICENCES: { name: string; licence: string; url: string; note: string }[] = [
  { name: 'Suwayomi-Server', licence: 'MPL-2.0', url: 'https://github.com/Suwayomi/Suwayomi-Server', note: 'Runs the manga sources' },
  { name: 'Fira Code', licence: 'SIL OFL 1.1', url: 'https://github.com/tonsky/FiraCode', note: 'The interface font' },
  { name: 'epub.js', licence: 'BSD-2-Clause', url: 'https://github.com/futurepress/epub.js', note: 'EPUB reader' },
  { name: 'PDF.js', licence: 'Apache-2.0', url: 'https://github.com/mozilla/pdf.js', note: 'PDF reader' },
  { name: 'Preact', licence: 'MIT', url: 'https://github.com/preactjs/preact', note: 'UI library' },
]

export function AboutSection() {
  const { manga, companion, companionOk, toast } = useApp()
  const suwayomi = useAsync(() => manga.serverVersion(), [manga])
  const health = useAsync(() => (companionOk ? companion.health() : Promise.resolve(null)), [companion, companionOk])
  // Tizen cannot open other pages: show the address instead of a link.
  const open = (url: string) => {
    if (isTizen) toast(url)
    else window.open(url, '_blank')
  }
  return (
    <div class="about">
      <div class="about-head">
        <span class="about-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markSvg }} />
        <div>
          <div class="about-name">Line</div>
          <div class="about-sub">Manga and books, from your own server</div>
        </div>
      </div>
      <Row first label="Version" end={<span class="tnum">{VERSION}</span>} onClick={() => toast('Line ' + VERSION + ' (' + BUILD + ')')} />
      <Row label="Build" end={<span class="tnum no-liga">{BUILD}</span>} onClick={() => toast('Build ' + BUILD)} />
      <Row label="Line server" end={<span class="tnum">{health.data ? health.data.version : companionOk ? '…' : 'not answering'}</span>} onClick={() => undefined} />
      <Row label="Suwayomi" end={<span class="tnum">{suwayomi.data || (suwayomi.error ? 'unreachable' : '…')}</span>} onClick={() => undefined} />
      <TvAppPanel noServerText="Set the Line server address under Server to get updates." />
      <h3 class="sheet-section">Source code</h3>
      <Row icon="external-link" label="GitHub" sub={REPO_URL} subClass="no-liga" onClick={() => open(REPO_URL)} />
      <h3 class="sheet-section">Licences</h3>
      {LICENCES.map((l) => (
        <Row key={l.name} label={l.name} sub={l.note + ' · ' + l.url.replace('https://', '')} subClass="no-liga"
          end={l.licence} onClick={() => open(l.url)} />
      ))}
    </div>
  )
}
