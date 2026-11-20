// First run on a TV, or when the server does not answer: ask where the Line server is.

import { useEffect, useRef, useState } from 'preact/hooks'
import { DEFAULT_PORT } from '../../api/server'
import { isTizen } from '../../platform'
import { ScreenFrame } from '../app'
import { Button, TextField } from '../components'
import markSvg from '../../../public/mark.svg?raw'

export function Connect(props: { initial: string; error?: string; onDone: (url: string) => void; onRetry: () => void }) {
  const [value, setValue] = useState(props.initial)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { document.title = 'Line' }, [])
  return (
    <ScreenFrame active class="connect">
      <div class="connect-box" ref={ref}>
        <h1 class="connect-brand">
          <span class="connect-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markSvg }} />
          Line
        </h1>
        <p>
          {props.error ? props.error + ' ' : ''}
          Where is your Line server? Type the address of the computer or NAS running it, for example
          {' '}<b>192.168.1.20</b>. The port defaults to {DEFAULT_PORT}.
        </p>
        <div class="toolbar">
          <TextField value={value} onInput={setValue} onSubmit={() => value.trim() && props.onDone(value)}
            placeholder={'192.168.1.20:' + DEFAULT_PORT} type="url" icon="server" first autoFocus={!isTizen} />
          <Button primary onClick={() => value.trim() && props.onDone(value)}>Connect</Button>
          {props.error ? <Button icon="refresh" onClick={props.onRetry}>Retry</Button> : null}

        </div>
      </div>
    </ScreenFrame>
  )
}
