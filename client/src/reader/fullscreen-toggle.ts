// Pure decisions of the reader fullscreen toggle (the DOM side is in use-fullscreen.tsx).

/** What a press of the toggle does: flips what is on screen right now, whatever the saved pref says. */
export function toggleTarget(activeNow: boolean): boolean {
  return !activeNow
}

/** Whether opening / changing the pref should try to apply it: only when the wish changed since last applied. */
export function shouldApply(lastApplied: boolean | null, wanted: boolean): boolean {
  return lastApplied !== wanted
}
