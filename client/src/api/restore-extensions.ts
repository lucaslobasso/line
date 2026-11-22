// Pure helpers for backups restored without their extensions: the restore summary lines and the
// "Source not installed" error mapping.

import type { ImportStatus } from './types'

export const SOURCE_MISSING_TEXT = "This manga's source extension isn't installed"

/** True for the Suwayomi error raised when a manga's source extension is not installed. */
export function isSourceMissing(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e)
  return /source not installed|source extension isn't installed/i.test(msg)
}

/** The message to show for a load error: a clear one for a missing source, else the original text. */
export function loadErrorText(e: unknown): string {
  return isSourceMissing(e) ? SOURCE_MISSING_TEXT : e instanceof Error ? e.message : String(e)
}

/** Summary lines for the extension step of a finished restore (empty when there is nothing to say). */
export function restoreExtensionLines(s: ImportStatus): string[] {
  const x = s.extensions
  if (!x) return []
  const lines: string[] = []
  if (x.installed.length) lines.push('Installed ' + x.installed.length + (x.installed.length === 1 ? ' extension' : ' extensions'))
  if (x.unmatched.length) lines.push(x.unmatched.length + (x.unmatched.length === 1 ? ' source' : ' sources') + ' not found in your extension repos')
  if (x.failed.length) lines.push(x.failed.length + (x.failed.length === 1 ? ' extension' : ' extensions') + ' failed to install: ' + x.failed.join('; '))
  if (x.error) lines.push('Could not install extensions: ' + x.error)
  return lines
}
