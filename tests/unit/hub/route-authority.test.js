import { describe, expect, test } from 'bun:test'
import { WINDOW_TOKEN } from '../../../src/server/hub/origin-guard.js'
import { fromWindow, trustedLocalOwner } from '../../../src/server/hub/route-authority.js'

const url = new URL('http://127.0.0.1:8790')
const req = (headers = {}) => ({ headers: new Headers(headers) })

describe('trusted local owner requests', () => {
  test('the exact owner origin or desktop window secret is trusted', () => {
    expect(trustedLocalOwner(req({ origin: url.origin }), url, false)).toBe(true)
    expect(trustedLocalOwner(req({ 'x-zod-window': WINDOW_TOKEN }), url, false)).toBe(true)
    expect(trustedLocalOwner(req({ origin: 'http://127.0.0.1:8791' }), url, false)).toBe(false)
    expect(trustedLocalOwner(req({ 'x-zod-window': 'guess' }), url, false)).toBe(false)
  })

  test('remote and extension-page calls are not owners, even with spoofed window fields', () => {
    expect(trustedLocalOwner(req({ origin: url.origin, 'x-forwarded-for': '10.0.0.8' }), url, true)).toBe(false)
    expect(
      trustedLocalOwner(req({ origin: 'chrome-extension://paired', 'x-zod-window': 'guess' }), url, false, {
        internal: true,
      }),
    ).toBe(false)
  })

  test('only explicitly internal routes accept a marker-free local server call', () => {
    expect(trustedLocalOwner(req(), url, false)).toBe(false)
    expect(trustedLocalOwner(req(), url, false, { internal: true })).toBe(true)
    expect(trustedLocalOwner(req({ 'sec-fetch-site': 'cross-site' }), url, false, { internal: true })).toBe(false)
  })

  test('window detection tells a window from other callers', () => {
    expect(fromWindow(new Headers({ 'sec-fetch-mode': 'cors' }))).toBe(true)
    expect(fromWindow(new Headers({ origin: 'views://mainview' }))).toBe(true)
    expect(fromWindow(new Headers())).toBe(false)
  })
})
