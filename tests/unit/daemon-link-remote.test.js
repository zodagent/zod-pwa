import { describe, expect, test } from 'bun:test'
import { createDaemonLink, remoteAddress } from '../../src/client/runtime/browser-hub/daemon.js'

describe('the address of a daemon on another computer', () => {
  test('https only, as an origin; plain http only to this computer', () => {
    expect(remoteAddress('home.example.com')).toEqual({ ok: true, url: 'https://home.example.com' })
    expect(remoteAddress('https://100.64.0.5:8780/some/path?x=1')).toEqual({ ok: true, url: 'https://100.64.0.5:8780' })
    expect(remoteAddress('http://localhost:9000')).toEqual({ ok: true, url: 'http://localhost:9000' })
    expect(remoteAddress('http://127.0.0.1:8781').ok).toBe(true)
    const plain = remoteAddress('http://192.168.1.20:8780')
    expect(plain.ok).toBe(false)
    expect(plain.error).toContain('https')
    expect(remoteAddress('http://home.example.com').ok).toBe(false)
    expect(remoteAddress('not an address at all').ok).toBe(false)
    expect(remoteAddress('javascript:alert(1)').ok).toBe(false)
  })
})

function memoryStore() {
  const m = new Map()
  return { get: (k) => m.get(k) || '', set: (k, v) => m.set(k, v) }
}

describe('pairing with a daemon on another computer', () => {
  const H = 'https://home.example.com'
  const json = (j, status = 200) => ({ status, ok: status < 400, json: async () => j })
  const daemon =
    (calls, { goodPassword = 'a long password here', hello = true } = {}) =>
    async (url, init = {}) => {
      calls.push({ url, auth: init.headers?.authorization, body: init.body && JSON.parse(init.body) })
      const routes = {
        [`${H}/api/browser/hello`]: () =>
          hello
            ? json({ daemon: true, version: '0.9.14', apiLevel: 2, os: 'linux' })
            : Promise.reject(new Error('down')),
        [`${H}/api/pair`]: () => {
          const b = JSON.parse(init.body)
          const right = b.password === goodPassword || b.code === goodPassword
          return right
            ? json({ ok: true, token: 'tok-remote-1' })
            : json({ ok: false, error: 'wrong password or code' }, 403)
        },
        [`${H}/api/daemon/status`]: () =>
          init.headers.authorization === 'Bearer tok-remote-1'
            ? json({ ok: true, version: '0.9.14', extension: { connected: false } })
            : json({ ok: false }, 401),
      }
      return routes[url]?.() ?? Promise.reject(new Error(`unexpected ${url}`))
    }

  test('a right password pairs; the address and token are what is kept, never the password', async () => {
    const calls = []
    const store = memoryStore()
    const link = createDaemonLink({ store, fetchImpl: daemon(calls) })
    const r = await link.pair('', undefined, { url: 'https://home.example.com/', password: 'a long password here' })
    expect(r).toMatchObject({ ok: true, url: 'https://home.example.com' })
    expect(JSON.parse(store.get('daemon'))).toEqual({ url: 'https://home.example.com', token: 'tok-remote-1' })
    expect(store.get('daemon')).not.toContain('long password')
    expect(link.remote()).toBe('https://home.example.com')
    const st = await link.status()
    expect(st).toMatchObject({ running: true, paired: true, remote: 'https://home.example.com' })
    expect(calls.some((c) => /^http:\/\/127\.0\.0\.1/.test(c.url))).toBe(false) // it never looked for a daemon on this computer
  })

  test('a wrong password says so and keeps nothing; a plain-http address is refused before any request', async () => {
    const calls = []
    const store = memoryStore()
    const link = createDaemonLink({ store, fetchImpl: daemon(calls) })
    const bad = await link.pair('', undefined, { url: 'https://home.example.com', password: 'wrong' })
    expect(bad).toMatchObject({ ok: false, error: 'wrong password or code' })
    expect(store.get('daemon')).toBe('')
    const calls2 = []
    const plain = await createDaemonLink({ store: memoryStore(), fetchImpl: daemon(calls2) }).pair('', undefined, {
      url: 'http://192.168.1.2:8780',
      password: 'x',
    })
    expect(plain.ok).toBe(false)
    expect(calls2).toEqual([])
  })

  test('an address where nothing answers is said plainly', async () => {
    const link = createDaemonLink({ store: memoryStore(), fetchImpl: daemon([], { hello: false }) })
    const r = await link.pair('', undefined, { url: 'https://home.example.com', password: 'a long password here' })
    expect(r.ok).toBe(false)
    expect(r.error).toContain('No Zod daemon answers')
  })

  test('when the remote stops answering, it is not searched for on this computer', async () => {
    const calls = []
    const store = memoryStore()
    store.set('daemon', JSON.stringify({ url: 'https://home.example.com', token: 'tok-remote-1' }))
    const link = createDaemonLink({ store, fetchImpl: daemon(calls, { hello: false }) })
    const st = await link.status()
    expect(st).toMatchObject({ running: false, paired: true, remote: 'https://home.example.com' })
    expect(calls.every((c) => c.url.startsWith('https://home.example.com'))).toBe(true)
  })
})
