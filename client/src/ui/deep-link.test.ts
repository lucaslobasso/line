import { describe, expect, it } from 'vitest'
import { deepLinkTarget, listenDeepLinks } from './deep-link'
import type { DeepLinkTarget } from './deep-link'

describe('deepLinkTarget', () => {
  it('opens a chapter over its series, on Home', () => {
    expect(deepLinkTarget('{"a":"read","id":"26","series":"2"}')).toEqual({
      tab: 'home',
      routes: [{ name: 'series', id: 2 }, { name: 'reader', seriesId: 2, chapterId: 26 }],
    })
  })

  it('opens a book over its detail page', () => {
    expect(deepLinkTarget('{"a":"book","id":"c599c3399ed0dec2"}')).toEqual({
      tab: 'home',
      routes: [{ name: 'bookDetail', id: 'c599c3399ed0dec2' }, { name: 'book', id: 'c599c3399ed0dec2' }],
    })
  })

  it('ignores anything else', () => {
    expect(deepLinkTarget(null)).toBeNull()
    expect(deepLinkTarget('')).toBeNull()
    expect(deepLinkTarget('not json')).toBeNull()
    expect(deepLinkTarget('{"a":"play","id":"1"}')).toBeNull()
    expect(deepLinkTarget('{"a":"read","id":"26"}')).toBeNull()
    expect(deepLinkTarget('{"a":"read","id":"x","series":"2"}')).toBeNull()
    expect(deepLinkTarget('{"a":"read","id":"-1","series":"2"}')).toBeNull()
    expect(deepLinkTarget('{"a":"read","id":"0","series":"2"}')).toBeNull()
    expect(deepLinkTarget('{"a":"book"}')).toBeNull()
  })
})

/** A SHELL_VERSION 3 loader: keeps one pending link until a listener comes, then delivers each click. */
function fakeShell(pending: string | null) {
  let cb: ((d: string) => void) | null = null
  const win = {
    __transitShell: {
      shell: 3,
      install() {},
      ready() {},
      onDeepLink(f: (d: string) => void) {
        cb = f
        if (pending) { const p = pending; pending = null; f(p) }
        return () => { cb = null }
      },
    },
  }
  return { win, click: (d: string) => { if (cb) cb(d) } }
}

describe('listenDeepLinks', () => {
  it('takes the cold-launch link at once, then each click while running', () => {
    const shell = fakeShell('{"a":"read","id":"13","series":"1"}')
    const seen: DeepLinkTarget[] = []
    const off = listenDeepLinks((t) => seen.push(t), shell.win)
    expect(seen).toHaveLength(1)
    expect(seen[0].routes[1]).toEqual({ name: 'reader', seriesId: 1, chapterId: 13 })

    shell.click('{"a":"nope"}')
    expect(seen).toHaveLength(1)
    shell.click('{"a":"book","id":"b1"}')
    expect(seen).toHaveLength(2)

    off()
    shell.click('{"a":"book","id":"b2"}')
    expect(seen).toHaveLength(2)
  })

  it('is a no-op without a loader (web) or on an older one', () => {
    const seen: DeepLinkTarget[] = []
    listenDeepLinks((t) => seen.push(t), {})()
    listenDeepLinks((t) => seen.push(t), { __transitShell: { shell: 2, install() {} } })()
    expect(seen).toHaveLength(0)
  })
})
