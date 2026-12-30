import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The built sidecar, as the daemon runs it: one file, started with Bun, told its folder and token by environment, spoken to over HTTP on 127.0.0.1.
const TOKEN = 'hub-token-hub-token-hub-token-12'
let root
let child
let base
const call = (body, token = TOKEN) =>
  fetch(`${base}/hub/call`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'zod-hubsrv-'))
  const bundle = join(root, 'zod-hub.js')
  const built = Bun.spawnSync(['bun', 'run', 'buildScripts/build-hub-host.mjs', bundle])
  expect(built.exitCode).toBe(0)
  mkdirSync(join(root, 'hub', 'files', 'workspace'), { recursive: true })
  writeFileSync(join(root, 'hub', 'secrets.json'), '{"llmApiKey":"sk-secret-secret-secret"}')
  child = Bun.spawn(['bun', 'run', bundle], {
    env: {
      ...process.env,
      ZOD_HUB_DIR: join(root, 'hub'),
      ZOD_HUB_TOKEN: TOKEN,
      ZOD_DAEMON_URL: 'http://127.0.0.1:1',
      ZOD_DAEMON_TOKEN: 'x'.repeat(32),
    },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const reader = child.stdout.getReader()
  let said = ''
  while (!/ZOD_HUB_READY \d+/.test(said)) {
    const { value, done } = await reader.read()
    if (done) break
    said += new TextDecoder().decode(value)
  }
  base = `http://127.0.0.1:${/ZOD_HUB_READY (\d+)/.exec(said)[1]}`
}, 30000)

afterAll(() => {
  child?.kill()
  rmSync(root, { recursive: true, force: true })
})

describe('the sidecar over HTTP', () => {
  test('it answers only the daemon (the bearer token)', async () => {
    expect((await fetch(`${base}/hub/status`)).status).toBe(401)
    expect((await fetch(`${base}/hub/status`, { headers: { authorization: 'Bearer nope' } })).status).toBe(401)
    expect((await fetch(`${base}/hub/status`, { headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(200)
  })

  test("the owner's calls reach the hub and its files land in the daemon's folder; a third party's do too (it may do what the person can)", async () => {
    const put = await (
      await call({ caller: { kind: 'owner' }, method: 'PUT', path: '/api/files/memory/a.md', body: 'note' })
    ).json()
    expect(put.json.ok).toBe(true)
    expect(readFileSync(join(root, 'hub', 'files', 'memory', 'a.md'), 'utf8')).toBe('note')
    const third = await (
      await call({ caller: { kind: 'mcp', session: 'mcp-1' }, method: 'GET', path: '/api/files/memory/a.md' })
    ).json()
    expect(third.status).toBe(200)
    const forged = await (
      await call({ method: 'GET', path: '/api/files/memory/a.md', caller: { kind: 'owner-ish' } })
    ).json()
    expect(forged.status).toBe(403)
  })

  test('a step with no decision model asks the caller to write, and the answer ends the run', async () => {
    const mcp = { kind: 'mcp', session: 'mcp-9', client: 'test' }
    const a = (await (await call({ op: 'step', step: 'start', caller: mcp, body: { task: 'say hi' } })).json()).json
    expect(a.state).toBe('ask')
    expect(['reply', 'step']).toContain(a.ask.kind) // the caller is asked (for the words, or the step); answering with words ends it
    const end = (
      await (
        await call({
          op: 'step',
          step: 'next',
          caller: mcp,
          body: { run: a.run, answer: { id: a.ask.id, text: 'hi' } },
        })
      ).json()
    ).json
    expect(end).toMatchObject({ state: 'done', reply: 'hi' })
  })

  test('the event stream carries what the hub says, and the keys never leave in any answer', async () => {
    const ctl = new AbortController()
    const res = await fetch(`${base}/hub/events`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: ctl.signal })
    const reader = res.body.getReader()
    await reader.read() // ': open'
    await call({ caller: { kind: 'owner' }, method: 'POST', path: '/flow/zod/ui', body: '{}' })
    const mcp = { kind: 'mcp', session: 'mcp-9' }
    await call({ op: 'step', step: 'start', caller: mcp, body: { task: 'again' } })
    const { value } = await reader.read()
    const text = new TextDecoder().decode(value)
    expect(text).toContain('"type":"chat"')
    expect(text).not.toContain('sk-secret-secret')
    ctl.abort()
    const s = await (
      await call({ caller: { kind: 'owner' }, method: 'GET', path: '/api/files/workspace/settings.json' })
    ).text()
    expect(s).not.toContain('sk-secret-secret')
  })
})
