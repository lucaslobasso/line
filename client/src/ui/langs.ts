// Language names for source / extension codes (Intl.DisplayNames is missing on Chromium 63).

const NAMES: { [code: string]: string } = {
  all: 'All', other: 'Other', en: 'English', es: 'Spanish', 'es-419': 'Spanish (LatAm)', ja: 'Japanese',
  ko: 'Korean', zh: 'Chinese', 'zh-hans': 'Chinese (Simpl.)', 'zh-hant': 'Chinese (Trad.)', fr: 'French',
  de: 'German', it: 'Italian', pt: 'Portuguese', 'pt-br': 'Portuguese (BR)', ru: 'Russian', id: 'Indonesian',
  vi: 'Vietnamese', th: 'Thai', tr: 'Turkish', ar: 'Arabic', pl: 'Polish', uk: 'Ukrainian', nl: 'Dutch',
  ca: 'Catalan', fil: 'Filipino', hi: 'Hindi', he: 'Hebrew', hu: 'Hungarian', ro: 'Romanian', sv: 'Swedish',
  cs: 'Czech', el: 'Greek', fa: 'Persian', bg: 'Bulgarian', ms: 'Malay', bn: 'Bengali', my: 'Burmese',
}

export function langName(code: string): string {
  const k = (code || '').toLowerCase()
  return NAMES[k] || code.toUpperCase()
}

/** Distinct languages, the user's picks and English first, "all" / "other" last. */
export function sortLangs(codes: string[], preferred: string[]): string[] {
  const set: { [k: string]: true } = {}
  codes.forEach((c) => { set[c] = true })
  const rank = (c: string) => {
    if (preferred.indexOf(c) >= 0) return 0
    if (c === 'en') return 1
    if (c === 'all' || c === 'other' || c === 'localsourcelang') return 3
    return 2
  }
  return Object.keys(set).sort((a, b) => rank(a) - rank(b) || langName(a).localeCompare(langName(b)))
}

/** An item passes when no languages are picked, its own is picked, or it is multi-language. */
export function langMatches(lang: string, picked: string[]): boolean {
  return !picked.length || picked.indexOf(lang) >= 0 || lang === 'all'
}
