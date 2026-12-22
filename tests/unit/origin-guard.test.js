import { describe, expect, test } from 'bun:test'
import { checkRequest, ownWindow, WINDOW_TOKEN } from '../../src/server/hub/origin-guard.js'

const h = (o) => new Headers(o)
describe('which web pages may talk to the local server', () => {
  test('the app, the desktop window and the extension pass', () => {
    expect(checkRequest(h({ host: '127.0.0.1:8790', origin: 'http://127.0.0.1:8790' })).ok).toBe(true)
    expect(checkRequest(h({ host: 'localhost:8790', origin: 'http://localhost:8790' })).ok).toBe(true)
    expect(checkRequest(h({ host: '127.0.0.1:8790', origin: 'views://mainview' })).ok).toBe(true)
    expect(checkRequest(h({ host: '127.0.0.1:8790', origin: 'chrome-extension://abcdef' })).ok).toBe(true)
    expect(checkRequest(h({ host: '[::1]:8790', origin: 'http://[::1]:8790' })).ok).toBe(true)
  })
  test('a program with no Origin (the server itself, MCP, curl) passes', () => {
    expect(checkRequest(h({ host: '127.0.0.1:8790' })).ok).toBe(true)
    expect(checkRequest(h({ host: '127.0.0.1:8790', 'sec-fetch-site': 'same-origin' })).ok).toBe(true)
  })
  test('another site, null origins and cross-site requests are refused', () => {
    expect(checkRequest(h({ host: '127.0.0.1:8790', origin: 'https://evil.example' })).ok).toBe(false)
    expect(checkRequest(h({ host: '127.0.0.1:8790', origin: 'null' })).ok).toBe(false)
    expect(checkRequest(h({ host: '127.0.0.1:8790', origin: 'http://127.0.0.1.evil.example' })).ok).toBe(false)
    expect(checkRequest(h({ host: '127.0.0.1:8790', 'sec-fetch-site': 'cross-site' })).ok).toBe(false)
  })
  test('a rebound name (DNS rebinding) is refused on a loopback-only server', () => {
    expect(checkRequest(h({ host: 'evil.example:8790', origin: 'http://evil.example:8790' })).ok).toBe(false)
    expect(checkRequest(h({ host: 'evil.example:8790' })).ok).toBe(false)
  })
  test('on a server open to the network the same host is the rule, and another site is still refused', () => {
    const open = { open: true }
    expect(checkRequest(h({ host: 'zod.lan:8790', origin: 'http://zod.lan:8790' }), open).ok).toBe(true)
    expect(checkRequest(h({ host: 'zod.lan:8790', origin: 'https://evil.example' }), open).ok).toBe(false)
  })
})

describe('what may be opened with the system', () => {
  test('web and mail links open; files, scripts and custom schemes do not', async () => {
    const { linkOk, fileOk } = await import('../../src/server/hub/origin-guard.js')
    expect(linkOk('https://example.com/a?b=1')).toBe(true)
    expect(linkOk('mailto:a@b.co')).toBe(true)
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'ms-msdt:/id', ''])
      expect(linkOk(bad)).toBe(false)
    expect(fileOk('/home/a/report.pdf')).toBe(true)
    for (const bad of ['/x/run.sh', 'C:\\x\\a.EXE', '/Applications/Foo.app', '/x/y.desktop'])
      expect(fileOk(bad)).toBe(false)
  })
})

describe('a path inside a folder', () => {
  test('a sibling that only shares the prefix is not inside', async () => {
    const { inside } = await import('../../src/server/hub/origin-guard.js')
    expect(inside('/app/wall/a.jpg', '/app/wall')).toBe(true)
    expect(inside('/app/wall-evil/a.jpg', '/app/wall')).toBe(false)
    expect(inside('/app/wall/../secret', '/app/wall')).toBe(false)
    expect(inside('/app/wall', '/app/wall')).toBe(false)
  })
})

describe("the desktop window's own requests (no Origin, marked cross-site)", () => {
  test('an approval answer must carry the window secret or the exact app origin', () => {
    const url = new URL('http://127.0.0.1:8790')
    expect(ownWindow(h({ 'x-zod-window': WINDOW_TOKEN }), url)).toBe(true)
    expect(ownWindow(h({ origin: url.origin }), url)).toBe(true)
    expect(ownWindow(h({ origin: 'http://127.0.0.1:8791' }), url)).toBe(false)
    expect(ownWindow(h({ origin: 'https://evil.example' }), url)).toBe(false)
    expect(ownWindow(h({ origin: 'not a url' }), url)).toBe(false)
    expect(ownWindow(h({}), url)).toBe(false)
  })
  test('the window secret opens every route; without it a cross-site call is still refused', async () => {
    const { refuse, WINDOW_TOKEN } = await import('../../src/server/hub/origin-guard.js')
    const win = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', host: '127.0.0.1:8790' }
    expect(refuse(h(win), { method: 'POST', pathname: '/api/state' })?.status).toBe(403)
    expect(refuse(h({ ...win, 'x-zod-window': WINDOW_TOKEN }), { method: 'POST', pathname: '/api/state' })).toBeNull()
    expect(refuse(h({ ...win, 'x-zod-window': 'guess' }), { method: 'POST', pathname: '/api/state' })?.status).toBe(403)
    expect(refuse(h(win), { method: 'GET', pathname: '/zod-chat', search: `?zod_win=${WINDOW_TOKEN}` })).toBeNull()
  })
  test('public wallpaper images load in CSS without a header; nothing else does', async () => {
    const { refuse } = await import('../../src/server/hub/origin-guard.js')
    const img = { 'sec-fetch-site': 'cross-site', host: '127.0.0.1:8790' }
    expect(refuse(h(img), { method: 'GET', pathname: '/zwall-asset/zod.jpg' })).toBeNull()
    expect(refuse(h(img), { method: 'GET', pathname: '/api/state' })?.status).toBe(403)
    expect(refuse(h(img), { method: 'POST', pathname: '/zwall-asset/zod.jpg' })?.status).toBe(403)
  })
})

test('a top-level load of the app page passes even when Chrome marks it cross-site; nothing else does', async () => {
  const { refuse } = await import('../../src/server/hub/origin-guard.js')
  const nav = {
    host: '127.0.0.1:8790',
    'sec-fetch-site': 'cross-site',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
  }
  expect(refuse(nav, { method: 'GET', pathname: '/' })).toBeNull()
  expect(refuse(nav, { method: 'GET', pathname: '/api/state' })?.status).toBe(403)
  expect(refuse(nav, { method: 'POST', pathname: '/' })?.status).toBe(403)
  expect(refuse({ ...nav, 'sec-fetch-mode': 'no-cors' }, { method: 'GET', pathname: '/' })?.status).toBe(403)
})
