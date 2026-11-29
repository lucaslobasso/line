// PIN gate Settings panels (transit-ui src/auth/panels.tsx) wired to Line's key hook and focus scopes.
// Wrappers, not direct references: app.tsx imports this module (same reason as update.tsx).

import { createAuthUi } from './transit/src/auth/panels'
import { useKeys } from './app'
import { focusEl, focusFirst, popScope, pushScope } from './focus'

export const { AccountPanel, UsersPanel } = createAuthUi({
  useKeys: (handler, active) => useKeys((a) => handler(a), active),
  pushScope: (el) => pushScope(el),
  popScope: (el) => popScope(el),
  focusFirst: () => focusFirst(),
  focusEl: (el) => focusEl(el),
})
