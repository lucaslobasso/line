// Centred dialogs (transit-ui `.dialog`): a name prompt and a confirm. They confine d-pad focus
// to themselves like a Sheet does, and Back closes them.

import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { isTizen } from '../platform'
import { useKeys } from './app'
import { Button, TextField, sheetOpened } from './components'
import { ensureFocus, focusEl, focused, popScope, pushScope } from './focus'

export function Dialog(props: { title: string; danger?: boolean; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const prev = focused()
    pushScope(el)
    sheetOpened(1)
    if (document.documentElement.classList.contains('keys')) ensureFocus()
    return () => {
      sheetOpened(-1)
      popScope(el)
      if (prev) focusEl(prev)
    }
  }, [])
  useKeys((a) => {
    if (a === 'back') {
      props.onClose()
      return true
    }
    return false
  }, true)
  return (
    <div class="dialog-layer">
      <div class="sheet-backdrop dialog-backdrop" onClick={props.onClose} />
      <div class={'dialog' + (props.danger ? ' dialog-danger' : '')} ref={ref} role="alertdialog" aria-modal="true" aria-label={props.title}>
        <h2 class="dialog-title">{props.title}</h2>
        {props.children}
      </div>
    </div>
  )
}

/** Asks for a name (new / rename category). `problem` returns a message while the name is not usable. */
export function NameDialog(props: {
  title: string
  initial?: string
  confirm: string
  placeholder?: string
  problem?: (name: string) => string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(props.initial || '')
  const [touched, setTouched] = useState(false)
  const problem = props.problem ? props.problem(name) : ''
  const save = () => {
    setTouched(true)
    if (!problem) props.onSave(name.trim())
  }
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <TextField value={name} onInput={(v) => { setName(v); setTouched(true) }} onSubmit={save} placeholder={props.placeholder || 'Name'} first autoFocus={!isTizen} />
      <div class={'field-hint' + (touched && problem ? ' field-hint-error' : '')}>{touched && problem ? problem : ' '}</div>
      <div class="dialog-actions">
        <Button onClick={props.onClose}>Cancel</Button>
        <Button primary disabled={!!problem} onClick={save}>{props.confirm}</Button>
      </div>
    </Dialog>
  )
}

export function ConfirmDialog(props: {
  title: string
  text: string
  confirm: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog title={props.title} danger={props.danger} onClose={props.onClose}>
      <p class="dialog-text">{props.text}</p>
      <div class="dialog-actions">
        <Button first onClick={props.onClose}>Cancel</Button>
        <Button primary={!props.danger} class={props.danger ? 'btn-danger' : ''} onClick={props.onConfirm}>{props.confirm}</Button>
      </div>
    </Dialog>
  )
}
