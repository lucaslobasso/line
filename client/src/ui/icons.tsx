// Inline 24x24 icons drawn with currentColor, so they follow the text colour in every state
// without image requests (nothing is loaded from the internet at runtime).

import type { VNode } from 'preact'

function stroke(d: string): VNode {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  )
}

const PATHS = {
  library: stroke('M4 4.5h4v15H4zM10 4.5h4v15h-4zM16.2 5.3l3.8-1 3 14.6-3.8 1z'),
  updates: stroke('M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0'),
  history: stroke('M12 7.5V12l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4.5V9H8'),
  browse: stroke('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z'),
  books: stroke('M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5'),
  gear: stroke('M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.6 7.6 0 0 1-2 1.2l-.3 2h-4l-.3-2a7.6 7.6 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7.7 7.7 0 0 1 0-3l-1.6-1.2 2-3.4 1.9.7a7.6 7.6 0 0 1 2-1.2l.3-2h4l.3 2a7.6 7.6 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7.7 7.7 0 0 1 0 3z'),
  back: stroke('M15 5l-7 7 7 7'),
  next: stroke('M9 5l7 7-7 7'),
  search: stroke('M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM16 16l5 5'),
  filter: stroke('M4 5h16l-6 7.5V19l-4 1.5v-8z'),
  sort: stroke('M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5'),
  refresh: stroke('M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5'),
  more: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2" fill="currentColor" /><circle cx="12" cy="12" r="2" fill="currentColor" /><circle cx="12" cy="19" r="2" fill="currentColor" /></svg>,
  check: stroke('M5 12.5l4.5 4.5L19 7.5'),
  checkAll: stroke('M2.5 12.5L7 17l9.5-9.5M12 16l1 1 9.5-9.5'),
  bookmark: stroke('M6.5 3.5h11v17L12 16l-5.5 4.5z'),
  bookmarkFill: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17L12 16l-5.5 4.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>,
  download: stroke('M12 4v11M7 10.5l5 5 5-5M5 20h14'),
  downloaded: stroke('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l3 3 5-6'),
  plus: stroke('M12 5v14M5 12h14'),
  minus: stroke('M5 12h14'),
  trash: stroke('M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10 10.5v6M14 10.5v6'),
  close: stroke('M6 6l12 12M18 6L6 18'),
  globe: stroke('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9S9.5 5.7 12 3z'),
  play: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" /></svg>,
  heart: stroke('M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z'),
  heartFill: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z" fill="currentColor" /></svg>,
  user: stroke('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0'),
  extension: stroke('M10 4.5a2 2 0 1 1 4 0V6h4v4h1.5a2 2 0 1 1 0 4H18v4.5H6V14h1.5a2 2 0 1 0 0-4H6V6h4z'),
  layout: stroke('M4 4h7v16H4zM13 4h7v16h-7z'),
  upload: stroke('M12 20V9M7 13.5l5-5 5 5M5 4h14'),
  web: stroke('M14 4h6v6M20 4l-9 9M18 14v5H5V6h5'),
}

export type IconName = keyof typeof PATHS

export function Icon(props: { name: IconName }) {
  return <span class="icon">{PATHS[props.name]}</span>
}
