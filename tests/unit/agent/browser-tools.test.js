import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The browser tools' side of the wire, against a stand-in for the extension: each tool sends the right command with its arguments, the
// extension's answer (including the `after` snapshot) comes back, a refusal or a silent extension is reported, and the tools that act or run
// code ask first while the ones that only look do not.
const dir = mkdtempSync(join(tmpdir(), 'zod-browser-'))
const was = { ZOD_DB_PATH: process.env.ZOD_DB_PATH }
process.env.ZOD_DB_PATH = join(dir, 'app.sqlite')
let B, db
const sent = []
const ws = { send: (m) => sent.push(JSON.parse(m)), close() {} }
const tool = (n) => B.browserTools().find((t) => t.name === n)
// run a tool, let the "extension" answer with `reply` (a result, or { error })
const via = async (name, args, reply) => {
  const p = tool(name).execute(args, {})
  await new Promise((r) => setTimeout(r, 5))
  const cmd = sent[sent.length - 1]
  B.onMessage(
    ws,
    JSON.stringify(
      reply?.__error ? { id: cmd.id, ok: false, error: reply.__error } : { id: cmd.id, ok: true, result: reply },
    ),
  )
  const out = await p
  return { cmd, ...JSON.parse(out.output[0].text), isError: out.isError }
}

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  db.updateSettings(() => ({ browserControl: true }))
  B = await import('../../../src/server/agent/browser.js')
  B.attach(ws)
  B.onMessage(ws, JSON.stringify({ type: 'hello', name: 'Chrome', version: '1.1.0' }))
})
afterAll(() => {
  try {
    db.updateSettings(() => ({}))
  } catch {
    /* reset */
  }
  rmSync(dir, { recursive: true, force: true })
})

test("every new tool sends its command with its arguments and returns the extension's answer", async () => {
  const cases = [
    ['browser_find', { query: 'Pay now', limit: 5 }, 'find', { found: 1 }],
    ['browser_hover', { ref: 4 }, 'hover', { hovered: 4, after: { url: 'u' } }],
    [
      'browser_fill',
      {
        fields: [
          { ref: 1, value: 'a' },
          { ref: 2, checked: true },
        ],
      },
      'fill',
      { filled: 2, of: 2 },
    ],
    ['browser_wait_for', { text: 'Done', seconds: 5 }, 'waitfor', { met: true }],
    ['browser_eval', { code: 'return 1' }, 'eval', { result: '1' }],
    ['browser_activate', { tabId: 7 }, 'activate', { tabId: 7 }],
    [
      'browser_click',
      { ref: 3, button: 'right', double: false, force: true },
      'click',
      { clicked: 3, after: { dialog: 'Sure?' } },
    ],
    ['browser_scroll', { direction: 'to', ref: 9 }, 'scroll', { scrolledTo: 9 }],
    ['browser_snapshot', { maxText: 500 }, 'snapshot', { url: 'u', elements: [] }],
  ]
  for (const [name, args, cmd, reply] of cases) {
    const r = await via(name, args, reply)
    expect(r.cmd.cmd, name).toBe(cmd)
    expect(r.cmd.args, name).toMatchObject(args)
    expect(r.isError, name).toBe(false)
    for (const [k, v] of Object.entries(reply)) expect(r[k], `${name}.${k}`).toEqual(v)
  }
})

test('an error from the page comes back as an error with its words', async () => {
  const r = await via('browser_click', { ref: 3 }, { __error: 'item 3 is covered by <div> "cookies"' })
  expect(r.isError).toBe(true)
  expect(r.error).toMatch(/covered by/)
})

test('looking does not ask; acting and running code do', () => {
  for (const [n, a] of [
    ['browser_find', { query: 'x' }],
    ['browser_wait_for', { text: 'x' }],
    ['browser_hover', { ref: 1 }],
    ['browser_snapshot', {}],
    ['browser_activate', { tabId: 1 }],
  ])
    expect(B.browserApproval(n, a), n).toBe('')
  expect(B.browserApproval('browser_fill', { fields: [{ ref: 1 }, { ref: 2 }] })).toMatch(/Fill in 2 field/)
  expect(B.browserApproval('browser_eval', { code: 'return document.cookie' })).toMatch(/Run code in your browser page/)
  expect(B.browserApproval('browser_click', { ref: 1 })).toMatch(/Click/)
})

test('off means off, and no extension means a plain explanation', async () => {
  db.updateSettings(() => ({ browserControl: false }))
  await expect(B.call('tabs')).rejects.toThrow(/Browser control is off/)
  db.updateSettings(() => ({ browserControl: true }))
  B.detach(ws)
  await expect(B.call('tabs')).rejects.toThrow(/not connected/)
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DB_PATH', was.ZOD_DB_PATH]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
