import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// the engine reads its paths when it loads, so they are set first, and never point at the real ~/.zodagent
const dir = mkdtempSync(join(tmpdir(), 'zod-engine-host-'))
const was = {
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR,
}
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_CONFIG_DIR = join(dir, 'config')

let H, db, createRunAuthority
const settings = { llmBaseUrl: 'http://faux.local/v1', llmModel: 'faux-1', llmApiKey: '' }
const requests = []
let script = []

const sse = (chunks) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const x of chunks)
          c.enqueue(new TextEncoder().encode(`data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`))
        c.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
const say = (t) => ({ text: t })
const call = (name, args, id) => ({ calls: [{ name, args, id }] })
const fauxFetch = async (_url, init) => {
  requests.push(JSON.parse(init.body))
  const r = script.shift() || say('(no more scripted answers)')
  const chunks = []
  if (r.text) chunks.push({ choices: [{ delta: { content: r.text } }] })
  for (const [i, c] of (r.calls || []).entries())
    chunks.push({
      choices: [
        {
          delta: {
            tool_calls: [{ index: i, id: c.id, function: { name: c.name, arguments: JSON.stringify(c.args) } }],
          },
        },
      ],
    })
  chunks.push(
    { choices: [{ delta: {}, finish_reason: r.calls ? 'tool_calls' : 'stop' }] },
    { choices: [], usage: { prompt_tokens: 20, completion_tokens: 5 } },
    '[DONE]',
  )
  return sse(chunks)
}

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  H = await import('../../../src/server/agent/engine-host.js')
  ;({ createRunAuthority } = await import('../../../src/server/agent/run-authority.js'))
  H.__useFetch(fauxFetch)
  db.saveSettings(settings)
})
afterAll(async () => {
  await H.closeAgent()
  rmSync(dir, { recursive: true, force: true })
})

async function chat(
  prompt,
  {
    runId = `chat-${Math.random().toString(36).slice(2)}`,
    approve = false,
    authority = createRunAuthority({ source: 'ui', attended: true }),
  } = {},
) {
  const events = []
  const asked = []
  await H.runAgent({
    req: { runId, prompt, settings, authority },
    emit: (e) => events.push(e),
    ctrl: {},
    hostCall: async (_c, p) => (asked.push(p.text), approve),
  })
  return {
    events,
    asked,
    runId,
    text: events
      .filter((e) => e.kind === 'token')
      .map((e) => e.text)
      .join(''),
    tools: events.filter((e) => e.kind === 'tool_start').map((e) => e.run.args.tool),
  }
}

test('a question is answered from a tool call, streamed into the chat', async () => {
  script = [call('files_list', { path: 'workspace' }, 'c1'), say('You have no chats yet.')]
  const r = await chat('what chats do I have?')
  expect(r.tools).toEqual(['files_list'])
  expect(r.text).toContain('You have no chats yet.')
  expect(r.events.some((e) => e.kind === 'tool_end' && e.patch.status === 'success')).toBe(true)
  expect(r.asked).toEqual([])
  expect(r.events.some((e) => e.kind === 'usage')).toBe(true)
})

const memFile = () => join(process.env.ZOD_DATA_DIR, 'workspace', 'memory', 'm1.md')
const write = () => call('files_write', { path: 'workspace/memory/m1.md', content: 'x' }, 'c1')

test('a change asks first: a no leaves it as it was', async () => {
  script = [write(), say('You did not allow it.')]
  const r = await chat('remember x', { approve: false })
  expect(r.asked.length).toBe(1)
  expect(r.asked[0]).toMatch(/Write the file workspace\/memory\/m1.md/)
  expect(existsSync(memFile())).toBe(false)
})

test('approving lets the same call make the change', async () => {
  script = [write(), say('Done.')]
  const r = await chat('remember x', { approve: true })
  expect(r.asked.length).toBe(1)
  expect(readFileSync(memFile(), 'utf8')).toBe('x')
  rmSync(memFile())
})

test('an unattended run is never allowed what needs approval, and nobody is asked', async () => {
  script = [write(), say('Not changed.')]
  const r = await chat('remember x', {
    runId: 'cronrun-test-1',
    approve: true,
    authority: createRunAuthority({ source: 'schedule', attended: false }),
  })
  expect(r.asked).toEqual([])
  expect(existsSync(memFile())).toBe(false)
})

test('a chat keeps one conversation: the next message carries the earlier ones', async () => {
  script = [say('first')]
  await chat('hello', { runId: 'keep-1' })
  script = [say('second')]
  await chat('and again', { runId: 'keep-1' })
  expect(JSON.stringify(requests.at(-1).messages)).toContain('hello')
  expect(requests.at(-1).messages[0].role).toBe('system')
})

test('a model that answers with nothing at all is reported unavailable, so the caller can fall back', async () => {
  script = [say('')]
  await expect(chat('hi', { runId: 'empty-1' })).rejects.toThrow(/empty answer/)
})

test('a work-only turn is asked once for its account', async () => {
  script = [call('files_list', { path: 'workspace' }, 'c1'), say(''), say('I looked at the files.')]
  const r = await chat('look around', { runId: 'report-1' })
  expect(r.text).toContain('I looked at the files.')
})

test('every decision is recorded as experience', async () => {
  const { readdirSync, readFileSync: rf } = await import('node:fs')
  const exp = join(process.env.ZOD_DATA_DIR, 'state', 'experience')
  const lines = readdirSync(exp).flatMap((f) => rf(join(exp, f), 'utf8').split('\n').filter(Boolean))
  expect(lines.length).toBeGreaterThan(0)
  expect(lines.map((l) => JSON.parse(l)).find((e) => e.decision)?.decision.op).toBe('act')
})

test('a terminal command runs as a native task and its output reaches the chat', async () => {
  script = [call('terminal_run', { command: 'echo hello-native' }, 't1'), say('It printed hello-native.')]
  const r = await chat('say hello in the terminal', { approve: true })
  const end = r.events.find((e) => e.kind === 'tool_end')
  expect(end.patch.status).toBe('success')
  expect(JSON.stringify(end.patch)).toContain('hello-native')
  expect(r.text).toContain('hello-native')
})

test('routine_run executes a program for the model', async () => {
  script = [call('routine_run', { code: 'return 6 * 7' }, 'r1'), say('It is 42.')]
  const r = await chat('what is 6 times 7, as a routine', { approve: true })
  const end = r.events.find((e) => e.kind === 'tool_end')
  expect(end.patch.status).toBe('success')
  expect(JSON.stringify(end.patch)).toContain('42')
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_CONFIG_DIR', was.ZOD_CONFIG_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
