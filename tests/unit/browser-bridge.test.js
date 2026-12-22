import { afterAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { join } from 'node:path'

const FILE = join(import.meta.dir, '../../extension/bridge/zod-browser-bridge.mjs')
const PORT = 19870 + Math.floor(Math.random() * 20)
const base = `http://127.0.0.1:${PORT}`
const proc = spawn('bun', [FILE], {
  env: { ...process.env, ZOD_BRIDGE_PORT: String(PORT) },
  stdio: ['pipe', 'pipe', 'ignore'],
})
let out = ''
proc.stdout.on('data', (d) => {
  out += d
})
const rpc = (o) => proc.stdin.write(`${JSON.stringify(o)}\n`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const reply = async (id) => {
  for (let i = 0; i < 40; i++) {
    const l = out.split('\n').find((x) => x.includes(`"id":${id},`))
    if (l) return JSON.parse(l)
    await sleep(50)
  }
  throw new Error(`no answer ${id}`)
}
afterAll(() => proc.kill())

describe('the standalone browser bridge', () => {
  test('answers the extension, refuses web pages and wrong tokens, relays tools', async () => {
    await sleep(500)
    expect((await (await fetch(`${base}/api/browser/hello`)).json()).app).toBe('zod-bridge')
    expect((await fetch(`${base}/api/browser`, { headers: { origin: 'https://evil.example' } })).status).toBe(403)
    const { token } = await (await fetch(`${base}/api/browser`)).json()
    const bad = await new Promise((r) => {
      const w = new WebSocket(`${base.replace('http', 'ws')}/zod-browser?token=nope`)
      w.onerror = () => r('refused')
      w.onopen = () => r('open')
    })
    expect(bad).toBe('refused')

    rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect((await reply(1)).result.tools.length).toBeGreaterThan(20)
    rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'browser_tabs', arguments: {} } })
    expect((await reply(2)).result.isError).toBe(true) // Chrome not connected yet

    const ws = new WebSocket(`${base.replace('http', 'ws')}/zod-browser?token=${token}`)
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.cmd) ws.send(JSON.stringify({ id: m.id, ok: true, result: { cmd: m.cmd, args: m.args } }))
    }
    await new Promise((r) => {
      ws.onopen = r
    })
    ws.send(JSON.stringify({ type: 'hello', name: 'Chrome', version: '1' }))
    await sleep(200)
    rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'browser_click', arguments: { ref: 5 } } })
    const r = await reply(3)
    expect(JSON.parse(r.result.content[0].text)).toEqual({ cmd: 'click', args: { ref: 5 } })
    ws.close()
  })
})
