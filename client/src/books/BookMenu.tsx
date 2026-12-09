// The overlay menu shared by the book readers: title, back, a page / position slider and
// reader-specific buttons. Styling lives in reader/reader.css (the manga reader's menu).

import type { ComponentChildren } from 'preact'
import { Button, RangeSlider } from '../ui/components'
import { NightButton } from '../ui/nightlight'
import { FullscreenButton } from '../reader/use-fullscreen'
import type { ReaderFullscreen } from '../reader/use-fullscreen'

export function BookMenu(props: {
  title: string
  subtitle?: string
  /** Buttons in the top bar, after the title (mode, fit, settings...). */
  actions?: ComponentChildren
  /** Slider position 0..max. */
  value: number
  max: number
  leftLabel: string
  rightLabel: string
  onSeek: (v: number) => void
  onClose: () => void
  onBack: () => void
  /** The title opens the book's detail page. */
  onDetails: () => void
  rtl?: boolean
  fs?: ReaderFullscreen
  /** Extra buttons next to the slider (the TOC of an EPUB). */
  bottomStart?: ComponentChildren
}) {
  return (
    <div class="reader-menu" onClick={props.onClose}>
      <div class="reader-top glass-bar glass-bar-top" onClick={(e) => e.stopPropagation()}>
        <Button class="btn-icon btn-ghost" icon="chevron-left" label="Back" onClick={props.onBack} />
        <button type="button" class="reader-titles reader-titles-btn" data-f="" tabIndex={-1} title="Details" onClick={props.onDetails}>
          <div class="reader-title no-liga">{props.title}</div>
          {props.subtitle ? <div class="reader-sub">{props.subtitle}</div> : null}
        </button>
        {props.actions}
        <NightButton />
        {props.fs && props.fs.supported ? <FullscreenButton fs={props.fs} /> : null}
      </div>
      <div class="reader-bottom glass-bar" onClick={(e) => e.stopPropagation()}>
        {props.bottomStart}
        <div class="reader-slider">
          <span class="reader-slider-label tnum">{props.rtl ? props.rightLabel : props.leftLabel}</span>
          <RangeSlider label="Position" fk="reader-slider" value={props.value} max={props.max} rtl={props.rtl} onSeek={props.onSeek} />
          <span class="reader-slider-label tnum">{props.rtl ? props.leftLabel : props.rightLabel}</span>

        </div>
      </div>
    </div>
  )
}
