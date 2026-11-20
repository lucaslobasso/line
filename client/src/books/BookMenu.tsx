// The overlay menu shared by the book readers: title, back, a page / position slider and
// reader-specific buttons. Styling lives in reader/reader.css (the manga reader's menu).

import type { ComponentChildren } from 'preact'
import { Button } from '../ui/components'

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
  rtl?: boolean
  /** Extra buttons next to the slider (the TOC of an EPUB). */
  bottomStart?: ComponentChildren
}) {
  return (
    <div class="reader-menu" onClick={props.onClose}>
      <div class="reader-top" onClick={(e) => e.stopPropagation()}>
        <Button class="btn-icon btn-ghost" icon="back" label="Back" onClick={props.onBack} />
        <div class="reader-titles">
          <div class="reader-title">{props.title}</div>
          {props.subtitle ? <div class="reader-sub">{props.subtitle}</div> : null}
        </div>
        {props.actions}
      </div>
      <div class="reader-bottom" onClick={(e) => e.stopPropagation()}>
        {props.bottomStart}
        <div class="reader-slider">
          <span>{props.leftLabel}</span>
          <input
            type="range"
            min={0}
            max={Math.max(0, props.max)}
            value={props.value}
            tabIndex={-1}
            dir={props.rtl ? 'rtl' : 'ltr'}
            onInput={(e) => props.onSeek(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <span>{props.rightLabel}</span>
        </div>
      </div>
    </div>
  )
}
