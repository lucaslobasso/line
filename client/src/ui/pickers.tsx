// A settings row that opens a sheet of options (instead of cycling through them on each press).

import { useState } from 'preact/hooks'
import { Icon, Row, Sheet } from './components'

export function PickerRow<T extends string | number>(props: {
  label: string
  title?: string
  value: T
  options: { value: T; label: string; sub?: string }[]
  onChange: (v: T) => void
  first?: boolean
}) {
  const [open, setOpen] = useState(false)
  const cur = props.options.filter((o) => o.value === props.value)[0]
  return (
    <div>
      <Row first={props.first} label={props.label} end={<span class="choice">{cur ? cur.label : String(props.value)}</span>}
        onClick={() => setOpen(true)} />
      {open ? (
        <Sheet title={props.title || props.label} onClose={() => setOpen(false)}>
          {props.options.map((o, i) => (
            <Row key={String(o.value)} first={i === 0} label={o.label} sub={o.sub} current={o.value === props.value}
              end={o.value === props.value ? <Icon name="check" /> : ''}
              onClick={() => { props.onChange(o.value); setOpen(false) }} />
          ))}
        </Sheet>
      ) : null}
    </div>
  )
}
