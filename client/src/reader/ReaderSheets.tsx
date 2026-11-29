// The manga reader's two sheets: settings (mode, fit, brightness, background, taps, wake lock,
// page number, preload; every change applies live) and the chapter list (jump, read / bookmark /
// download state).

import { useEffect, useRef } from 'preact/hooks'
import type { Chapter } from '../api/types'
import { Chip, RangeSlider, Row, Sheet, Toggle, chapterLabel } from '../ui/components'
import { fullscreenSupported } from '../fullscreen'
import { useNight } from '../ui/nightlight'
import { Icon } from '../ui/transit/src/Icon'
import type { IconName } from '../ui/transit/src/Icon'
import { MODE_LABEL, isDouble, isPaged, isRtl } from './paging'
import type { ReaderMode } from './paging'
import {
  BACKGROUNDS, BACKGROUND_LABEL, BRIGHTNESS_STEPS, FITS, FIT_LABEL, PRELOADS, brightnessToStep, stepToBrightness,
} from './reader-prefs'
import type { ReaderLook } from './reader-prefs'

const MODES: ReaderMode[] = ['rtl', 'ltr', 'double-rtl', 'double-ltr', 'webtoon']
const MODE_ICON: { [m in ReaderMode]: IconName } = {
  rtl: 'read-rtl', ltr: 'read-ltr', 'double-rtl': 'read-rtl', 'double-ltr': 'read-ltr', webtoon: 'read-webtoon',
}
const FIT_ICON: { [f in ReaderLook['fit']]: IconName | null } = {
  screen: 'fit-screen', width: 'fit-width', height: 'fit-height', original: null,
}

const canWakeLock = (): boolean => {
  try { return !!(navigator as Navigator & { wakeLock?: unknown }).wakeLock } catch (e) { return false }
}

export function SettingsSheet(props: {
  title: string
  mode: ReaderMode
  look: ReaderLook
  seriesOnly: boolean
  coverAlone: boolean
  onMode: (m: ReaderMode) => void
  onLook: (patch: Partial<ReaderLook>) => void
  onSeriesOnly: (on: boolean) => void
  onCoverAlone: (v: boolean) => void
  onClose: () => void
}) {
  const { look, mode } = props
  const night = useNight()
  return (
    <Sheet title="Reader settings" sub={props.title} onClose={props.onClose}>
      <div class="rs">
        <Row first icon="bookmark" label="This series only" sub="Keep these settings for this series"
          end={<Toggle on={props.seriesOnly} />} onClick={() => props.onSeriesOnly(!props.seriesOnly)} />

        <h3 class="sheet-section">Reading mode</h3>
        <div class="rs-chips chips">
          {MODES.map((m) => (
            <Chip key={m} current={m === mode} onClick={() => props.onMode(m)}>
              <Icon name={MODE_ICON[m]} /> {MODE_LABEL[m]}
            </Chip>
          ))}
        </div>

        {isPaged(mode) ? (
          <>
            <h3 class="sheet-section">Fit</h3>
            <div class="rs-chips chips">
              {FITS.map((f) => (
                <Chip key={f} current={f === look.fit} onClick={() => props.onLook({ fit: f })}>
                  {FIT_ICON[f] ? <Icon name={FIT_ICON[f] as IconName} /> : null} {FIT_LABEL[f]}
                </Chip>
              ))}
            </div>
          </>
        ) : null}

        <h3 class="sheet-section">Brightness</h3>
        <div class="rs-slider">
          <Icon name="brightness" />
          <RangeSlider label="Brightness" fk="rs-brightness" value={brightnessToStep(look.brightness)} max={BRIGHTNESS_STEPS}
            onSeek={(v) => props.onLook({ brightness: stepToBrightness(v) })} />
          <span class="rs-value tnum">{look.brightness}%</span>
        </div>

        <h3 class="sheet-section">Background</h3>
        <div class="rs-chips chips">
          {BACKGROUNDS.map((b) => (
            <Chip key={b} current={b === look.background} onClick={() => props.onLook({ background: b })}>
              <span class={'rs-swatch sw-' + b} /> {BACKGROUND_LABEL[b]}
            </Chip>
          ))}
        </div>

        <h3 class="sheet-section">Controls</h3>
        <Row label="Invert tap zones" sub={isRtl(mode) !== look.invertTaps ? 'Left edge goes forward' : 'Right edge goes forward'}
          end={<Toggle on={look.invertTaps} />} onClick={() => props.onLook({ invertTaps: !look.invertTaps })} />
        <Row label="Keep screen awake" sub={canWakeLock() ? undefined : 'Only where the device allows it'}
          end={<Toggle on={look.keepAwake} />} onClick={() => props.onLook({ keepAwake: !look.keepAwake })} />
        <Row label="Night light" sub="This session; set the schedule in Settings" end={<Toggle on={night.active} />} onClick={night.toggle} />
        {fullscreenSupported ? (
          <Row label="Fullscreen" end={<Toggle on={look.fullscreen} />} onClick={() => props.onLook({ fullscreen: !look.fullscreen })} />
        ) : null}
        <Row label="Show page number" end={<Toggle on={look.pageNumber} />} onClick={() => props.onLook({ pageNumber: !look.pageNumber })} />
        {isDouble(mode) ? (
          <Row label="Double page: cover alone" sub="Applies to every series" end={<Toggle on={props.coverAlone} />}
            onClick={() => props.onCoverAlone(!props.coverAlone)} />
        ) : null}

        <h3 class="sheet-section">Pages to preload</h3>
        <div class="rs-chips chips">
          {PRELOADS.map((n) => (
            <Chip key={n} current={n === look.preload} onClick={() => props.onLook({ preload: n })}>{n}</Chip>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

export function ChapterSheet(props: {
  chapters: Chapter[]
  currentId: number
  onJump: (id: number) => void
  onClose: () => void
}) {
  // Newest first, like the series screen.
  const list = props.chapters.slice().sort((a, b) => b.sourceOrder - a.sourceOrder)
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = holder.current && (holder.current.querySelector('.is-current') as HTMLElement | null)
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' })
  }, [])
  const hasCurrent = list.some((c) => c.id === props.currentId)
  return (
    <Sheet title="Chapters" sub={list.length + ' chapters'} onClose={props.onClose}>
      <div ref={holder}>
        {list.map((c, i) => {
          const isCur = c.id === props.currentId
          const flags: string[] = []
          if (isCur) flags.push('Reading')
          else if (c.isRead) flags.push('Read')
          else if (c.lastPageRead > 0) flags.push('Page ' + (c.lastPageRead + 1) + (c.pageCount ? ' of ' + c.pageCount : ''))
          return (
            <Row key={c.id} first={isCur || (!hasCurrent && i === 0)} current={isCur}
              label={<span class={c.isRead && !isCur ? 'rs-read' : undefined}>{chapterLabel(c)}</span>}
              sub={flags.length ? flags.join(' · ') : undefined}
              end={(c.isBookmarked || c.isDownloaded) ? (
                <span class="rs-flags">
                  {c.isBookmarked ? <span class="rs-flag" title="Bookmarked"><Icon name="bookmark-filled" /></span> : null}
                  {c.isDownloaded ? <span class="rs-flag" title="Downloaded"><Icon name="check-circle" /></span> : null}
                </span>
              ) : undefined}
              onClick={() => props.onJump(c.id)} />
          )
        })}
      </div>
    </Sheet>
  )
}
