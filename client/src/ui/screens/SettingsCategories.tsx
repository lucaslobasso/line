// Settings > Categories: create, rename, reorder (move up / down buttons, which the d-pad can
// press) and delete. Suwayomi keeps them; the library tabs follow the order.

import { useState } from 'preact/hooks'
import type { Category } from '../../api/types'
import { useApp } from '../app'
import { Button, Loader, Message, errorText, useAsync } from '../components'
import { movedPosition, nameProblem, userCategories } from '../categories'
import { ConfirmDialog, NameDialog } from '../dialogs'
import { focusKey } from '../focus'

type DialogState = { kind: 'new' } | { kind: 'rename'; cat: Category } | { kind: 'delete'; cat: Category } | null

export function CategoriesSection() {
  const { manga, toast } = useApp()
  const cats = useAsync(() => manga.categories(), [manga])
  const [dialog, setDialog] = useState<DialogState>(null)
  const [busy, setBusy] = useState(false)

  const run = (p: Promise<unknown>, done?: string) => {
    setBusy(true)
    return p.then(() => { if (done) toast(done) }, (e) => toast(errorText(e)))
      .then(() => { setBusy(false); cats.reload() })
  }

  const move = (user: Category[], c: Category, delta: number) => {
    const pos = movedPosition(user, c.id, delta)
    if (pos == null || busy) return
    run(manga.moveCategory(c.id, pos)).then(() => {
      // The list re-renders in the new order; put the d-pad back on the button just pressed.
      window.setTimeout(() => {
        if (document.documentElement.classList.contains('keys')) focusKey('cat-' + (delta < 0 ? 'up-' : 'dn-') + c.id)
      }, 0)
    })
  }

  return (
    <Loader state={cats}>
      {(all) => {
        const user = userCategories(all)
        return (
          <div>
            <div class="toolbar">
              <Button primary first icon="plus" onClick={() => setDialog({ kind: 'new' })}>New category</Button>
            </div>
            {user.length === 0 ? (
              <Message icon="tag" title="No categories yet" text="Categories group the library into tabs. Series without one stay in Default." />
            ) : (
              <div class="list">
                {user.map((c, i) => (
                  <div class="item cat-row" key={c.id}>
                    <div class="item-main" data-f="" tabIndex={-1} onClick={() => setDialog({ kind: 'rename', cat: c })}>
                      <div class="item-text">
                        <div class="item-title">{c.name}</div>
                        <div class="item-sub tnum">Tab {i + 1} · select to rename</div>
                      </div>
                    </div>
                    <Button class="btn-icon btn-ghost" icon="chevron-up" label={'Move ' + c.name + ' up'} fk={'cat-up-' + c.id}
                      disabled={i === 0} onClick={() => move(user, c, -1)} />
                    <Button class="btn-icon btn-ghost" icon="chevron-down" label={'Move ' + c.name + ' down'} fk={'cat-dn-' + c.id}
                      disabled={i === user.length - 1} onClick={() => move(user, c, 1)} />
                    <Button class="btn-icon btn-ghost" icon="trash" label={'Delete ' + c.name} onClick={() => setDialog({ kind: 'delete', cat: c })} />
                  </div>
                ))}
              </div>
            )}
            {dialog && dialog.kind === 'new' ? (
              <NameDialog title="New category" confirm="Create" placeholder="Category name"
                problem={(n) => nameProblem(user, n)}
                onClose={() => setDialog(null)}
                onSave={(n) => { setDialog(null); run(manga.createCategory(n), 'Category created') }} />
            ) : null}
            {dialog && dialog.kind === 'rename' ? (
              <NameDialog title="Rename category" confirm="Save" initial={dialog.cat.name}
                problem={(n) => nameProblem(user, n, dialog.cat.id)}
                onClose={() => setDialog(null)}
                onSave={(n) => { const id = dialog.cat.id; setDialog(null); run(manga.renameCategory(id, n), 'Renamed') }} />
            ) : null}
            {dialog && dialog.kind === 'delete' ? (
              <ConfirmDialog danger title={'Delete "' + dialog.cat.name + '"?'} confirm="Delete"
                text="The series in it stay in your library; they just lose this category."
                onClose={() => setDialog(null)}
                onConfirm={() => { const id = dialog.cat.id; setDialog(null); run(manga.deleteCategory(id), 'Category deleted') }} />
            ) : null}
          </div>
        )
      }}
    </Loader>
  )
}
