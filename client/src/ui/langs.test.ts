import { describe, expect, it } from 'vitest'
import { langMatches, langName, sortLangs } from './langs'

describe('languages', () => {
  it('names codes, falling back to the code', () => {
    expect(langName('en')).toBe('English')
    expect(langName('pt-BR')).toBe('Portuguese (BR)')
    expect(langName('xx')).toBe('XX')
  })

  it('puts picked languages and English first, all/other last', () => {
    expect(sortLangs(['all', 'ja', 'en', 'es', 'ja'], ['es'])).toEqual(['es', 'en', 'ja', 'all'])
  })

  it('matches nothing picked, the picked ones, and multi-language items', () => {
    expect(langMatches('fr', [])).toBe(true)
    expect(langMatches('fr', ['en'])).toBe(false)
    expect(langMatches('en', ['en'])).toBe(true)
    expect(langMatches('all', ['en'])).toBe(true)
  })
})
