import { expect, test } from 'bun:test'

// the browser bridge: off by default, needs the extension, and carries commands to it and answers back
const db = await import('../../../src/server/core/settings.js')
const b = await import('../../../src/server/agent/browser.js')
const fake = () => {
  const sent = []
  return { sent, send: (m) => sent.push(JSON.parse(m)), close() {} }
}
const on = (v) => db.updateSettings((cur) => ({ ...(cur || {}), browserControl: v }))
const tool = (n) => b.browserTools().find((t) => t.name === n)
const run = async (n, a = {}) => JSON.parse((await tool(n).execute(a, {})).output[0].text)

test('off: every action refuses and says how to turn it on', async () => {
  on(false)
  expect((await run('browser_tabs')).error).toMatch(/Browser control is off/)
  expect(b.browserPreamble()).toBe('')
})

test('on but no extension: the error says how to install it', async () => {
  on(true)
  expect((await run('browser_tabs')).error).toMatch(/extension is not connected/)
  expect((await run('browser_status')).connected).toBe(false)
})

test('a command goes to the extension and its answer comes back', async () => {
  on(true)
  const ws = fake()
  b.attach(ws)
  b.onMessage(ws, JSON.stringify({ type: 'hello', name: 'Chrome', version: '1.0.0' }))
  expect(ws.sent[0].type).toBe('welcome')
  expect(b.status().connected).toBe(true)
  const p = run('browser_snapshot', { tabId: 7 })
  await new Promise((r) => setTimeout(r, 5))
  const cmd = ws.sent[1]
  expect(cmd.cmd).toBe('snapshot')
  expect(cmd.args.tabId).toBe(7)
  b.onMessage(
    ws,
    JSON.stringify({
      id: cmd.id,
      ok: true,
      result: { url: 'https://x.test', elements: [{ ref: 1, tag: 'button', label: 'Go' }] },
    }),
  )
  expect((await p).elements[0].label).toBe('Go')
  const q = run('browser_click', { ref: 9 })
  await new Promise((r) => setTimeout(r, 5))
  b.onMessage(ws, JSON.stringify({ id: ws.sent[2].id, ok: false, error: 'no element 9: read the page again' }))
  expect((await q).error).toMatch(/no element 9/)
  const shot = tool('browser_screenshot').execute({}, {})
  await new Promise((r) => setTimeout(r, 5))
  b.onMessage(
    ws,
    JSON.stringify({
      id: ws.sent[3].id,
      ok: true,
      result: { url: 'https://x.test', data: 'AAAA', mimeType: 'image/jpeg' },
    }),
  )
  const out = await shot
  expect(out.output[1]).toEqual({ type: 'image', data: 'AAAA', mimeType: 'image/jpeg' })
  b.detach(ws)
  expect(b.status().connected).toBe(false)
  on(false)
})

test('the pairing token is stable until renewed, and actions ask first while reading does not', () => {
  const t = b.token()
  expect(t).toMatch(/^[0-9a-f]{32}$/)
  expect(b.token()).toBe(t)
  expect(b.newToken()).not.toBe(t)
  expect(b.browserApproval('browser_click', { ref: 3 })).toMatch(/Click item 3/)
  expect(b.browserApproval('browser_open', { url: 'https://a.test' })).toMatch(/Open https:\/\/a.test/)
  expect(b.browserApproval('browser_snapshot')).toBe('')
  expect(b.browserApproval('browser_tabs')).toBe('')
  expect(b.browserApproval('browser_screenshot')).toBe('')
})

test("the browser's own switch decides, and the pairing is the computer's", async () => {
  const ws = fake()
  b.attach(ws)
  b.onMessage(ws, JSON.stringify({ type: 'hello', name: 'Chrome', version: '1.0.0' }))
  on(true)
  const p = run('browser_tabs')
  await new Promise((r) => setTimeout(r, 5))
  const cmd = ws.sent.at(-1)
  expect(cmd.cmd).toBe('tabs')
  b.onMessage(ws, JSON.stringify({ id: cmd.id, ok: true, result: { tabs: [{ id: 1 }] } }))
  expect((await p).tabs).toEqual([{ id: 1 }])
  on(false)
  expect((await run('browser_tabs')).error).toMatch(/Browser control is off/)
  b.detach(ws)
})
