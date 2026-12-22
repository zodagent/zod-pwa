// Phone access (src/server/hub/phone-access.js): a pairing token guards a reverse proxy that is only up while it is switched on.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createPhoneAccess } from '../../../src/server/hub/phone-access.js'

let main
let phone
let base
let token

beforeAll(() => {
  main = Bun.serve({
    port: 0,
    fetch(req, srv) {
      const url = new URL(req.url)
      if (url.pathname === '/ws')
        return srv.upgrade(req, { data: { xff: req.headers.get('x-forwarded-for') } })
          ? undefined
          : new Response('no', { status: 400 })
      return req.arrayBuffer().then((b) =>
        Response.json({
          path: url.pathname + url.search,
          method: req.method,
          body: new TextDecoder().decode(b),
          xff: req.headers.get('x-forwarded-for'),
          host: req.headers.get('host'),
          cookie: req.headers.get('cookie'),
        }),
      )
    },
    websocket: {
      open(ws) {
        ws.send(`hello ${ws.data.xff ? 'forwarded' : 'direct'}`)
      },
      message(ws, m) {
        ws.send(`echo ${m}`)
      },
    },
  })
  phone = createPhoneAccess({ mainPort: () => main.port })
  const st = phone.start()
  base = `http://127.0.0.1:${st.port}`
  token = new URL(st.urls[0] || `http://x/?pair=${/pair=(\w+)/.exec(st.urls.join(' '))?.[1] || ''}`).searchParams.get(
    'pair',
  )
})

afterAll(() => {
  phone.stop()
  main.stop(true)
})

test('while on, it reports an address with a pairing token for each network address', () => {
  const st = phone.status()
  expect(st.on).toBe(true)
  expect(st.port).toBeGreaterThan(0)
  for (const u of st.urls) expect(u).toMatch(/^http:\/\/[\d.]+:\d+\/\?pair=[0-9a-f]{36}$/)
})

test('a request with no token, or the wrong one, gets nothing from Zod', async () => {
  const a = await fetch(`${base}/api/bootstrap`)
  expect(a.status).toBe(401)
  const b = await fetch(`${base}/api/bootstrap?pair=nope`)
  expect(b.status).toBe(401)
  const c = await fetch(`${base}/`, { headers: { cookie: 'zod_phone=wrong' } })
  expect(c.status).toBe(401)
})

test('the code opens a session: the token becomes a cookie and the address is cleaned', async () => {
  const r = await fetch(`${base}/some/page?x=1&pair=${token}`, { redirect: 'manual' })
  expect(r.status).toBe(302)
  expect(r.headers.get('location')).toBe('/some/page?x=1')
  expect(r.headers.get('set-cookie')).toContain(`zod_phone=${token}`)
  expect(r.headers.get('set-cookie')).toContain('HttpOnly')
})

test('with the cookie, requests reach Zod marked as forwarded, with their path, query and body intact', async () => {
  const cookie = `zod_phone=${token}`
  const g = await (await fetch(`${base}/api/bootstrap?a=1`, { headers: { cookie } })).json()
  expect(g.path).toBe('/api/bootstrap?a=1')
  expect(g.xff).toBeTruthy()
  expect(g.host).toBe(base.replace('http://', ''))
  expect(g.cookie).toBeNull() // the pairing cookie stays on the proxy
  const p = await (
    await fetch(`${base}/api/chat`, { method: 'POST', headers: { cookie }, body: '{"hello":"world"}' })
  ).json()
  expect(p.method).toBe('POST')
  expect(p.body).toBe('{"hello":"world"}')
})

test('a WebSocket is relayed both ways, and Zod sees it as forwarded', async () => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie: `zod_phone=${token}` } })
  const got = []
  await new Promise((resolve, reject) => {
    ws.onmessage = (e) => {
      got.push(String(e.data))
      if (got.length === 1) ws.send('hi')
      if (got.length === 2) resolve()
    }
    ws.onerror = () => reject(new Error('socket error'))
    setTimeout(() => reject(new Error('timed out')), 4000)
  })
  ws.close()
  expect(got).toEqual(['hello forwarded', 'echo hi'])
})

test('a WebSocket without the token is refused', async () => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`)
  const ok = await new Promise((resolve) => {
    ws.onopen = () => resolve(true)
    ws.onerror = () => resolve(false)
    ws.onclose = () => resolve(false)
    setTimeout(() => resolve(false), 2000)
  })
  expect(ok).toBe(false)
})

test('switching it off closes the address and forgets the token', async () => {
  const off = phone.stop()
  expect(off.on).toBe(false)
  expect(off.urls).toEqual([])
  await expect(fetch(`${base}/`, { headers: { cookie: `zod_phone=${token}` } })).rejects.toThrow()
  // and a new session gets a new token
  const again = phone.start()
  const next = /pair=(\w+)/.exec(again.urls.join(' '))?.[1]
  expect(next).toBeTruthy()
  expect(next).not.toBe(token)
})
