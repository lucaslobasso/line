import { describe, expect, it } from 'vitest'
import { SOURCE_MISSING_TEXT, isSourceMissing, loadErrorText, restoreExtensionLines } from './restore-extensions'
import { GraphQLError } from './suwayomi'

describe('source not installed mapping', () => {
  const raw = new GraphQLError('SourceNotInstalledException: Source not installed: 1234')
  it('recognises the Suwayomi error', () => {
    expect(isSourceMissing(raw)).toBe(true)
    expect(isSourceMissing(new Error('Cannot reach the manga server'))).toBe(false)
  })
  it('maps it to a clear message and leaves others alone', () => {
    expect(loadErrorText(raw)).toBe(SOURCE_MISSING_TEXT)
    expect(isSourceMissing(SOURCE_MISSING_TEXT)).toBe(true)
    expect(loadErrorText(new Error('boom'))).toBe('boom')
  })
})

describe('restoreExtensionLines', () => {
  it('summarises installs and unmatched sources', () => {
    const lines = restoreExtensionLines({ state: 'success', extensions: { installed: ['A', 'B'], unmatched: ['1'], failed: [] } })
    expect(lines).toEqual(['Installed 2 extensions', '1 source not found in your extension repos'])
  })
  it('reports failures and a step error, and nothing without a report', () => {
    expect(restoreExtensionLines({ state: 'success' })).toEqual([])
    expect(restoreExtensionLines({ state: 'success', extensions: { installed: [], unmatched: [], failed: ['A: x'], error: 'down' } }))
      .toEqual(['1 extension failed to install: A: x', 'Could not install extensions: down'])
  })
})
