import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decisionOf, decisionPolicy } from '../../../src/engine/policy/t1-model.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-decision-'))
const was = {
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR,
}
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_CONFIG_DIR = join(dir, 'config')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const reply = (text, calls = []) => ({
  text,
  toolCalls: calls.map((c, i) => ({ id: `c${i}`, name: c[0], arguments: c[1] ?? {} })),
})

test('a tool call, a control call and plain words each become one decision', () => {
  expect(decisionOf(reply('', [['files_list', { path: '.' }]]))).toEqual({
    op: 'act',
    calls: [{ id: 'c0', capability: 'files_list', args: { path: '.' } }],
  })
  expect(decisionOf(reply('', [['finish', { status: 'blocked', say: 'no' }]]))).toEqual({
    op: 'finish',
    status: 'blocked',
    say: 'no',
  })
  expect(decisionOf(reply('', [['ask_person', { text: 'which?' }]]))).toEqual({ op: 'ask', text: 'which?' })
  expect(decisionOf(reply('', [['write_words', { role: 'answer', brief: 'explain' }]]))).toMatchObject({
    op: 'generate',
    role: 'answer',
  })
  expect(decisionOf(reply('', [['delegate_call', { capability: 'routine_run' }]]))).toMatchObject({
    op: 'construct',
    for: 'routine_run',
    kind: 'program',
  })
  expect(decisionOf(reply('Hello there'))).toEqual({ op: 'finish', status: 'done', say: 'Hello there' })
  expect(decisionOf(reply(''))).toBe(null)
  expect(decisionOf(reply('', [['files_list', { __unparsed: '{"pa' }]]))).toBe(null)
})

const tier = (name, fn) => ({ tier: name, decide: fn })
const state = { history: [], shortlist: [] }

test('an unreachable model is passed over for the next one, and the decision is the next one’s', async () => {
  const seen = []
  const p = decisionPolicy({
    tiers: [
      tier('T1', async () => {
        throw new Error('ECONNREFUSED')
      }),
      tier('T1b', async () => ({ raw: { op: 'finish', status: 'done', say: 'ok' } })),
    ],
    onEscalate: (e) => seen.push(e),
  })
  const r = await p.decide({ state })
  expect(r.decision.say).toBe('ok')
  expect(r.tier).toBe('T1b')
  expect(seen[0]).toMatchObject({ from: 'T1' })
})

test('with no tier able to give a usable decision the person is asked, never a guess acted on', async () => {
  const p = decisionPolicy({ tiers: [tier('T1', async () => ({ raw: { op: 'approve' } }))] })
  const r = await p.decide({ state })
  expect(r.decision.op).toBe('ask')
})

test('with no model at all the run says so, and a silent model is reported as not answering', async () => {
  expect((await decisionPolicy({ tiers: [] }).decide({ state })).decision).toMatchObject({
    op: 'finish',
    status: 'blocked',
  })
  await expect(decisionPolicy({ tiers: [tier('T1', async () => ({ raw: null }))] }).decide({ state })).rejects.toThrow(
    /empty answer/,
  )
})

// ── through the app: the decision model, a specialist, and the gate ──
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
  )
const say = (t) => ({ text: t })
const call = (name, args, id = 'c1') => ({ calls: [{ name, args, id }] })
const fauxFetch = async (url, init) => {
  const body = JSON.parse(init.body)
  requests.push({ url: String(url), body })
  const r = script.shift() || say('(no more scripted answers)')
  if (r.fail) return new Response('busy', { status: 401 })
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
  chunks.push({ choices: [{ delta: {}, finish_reason: r.calls ? 'tool_calls' : 'stop' }] }, '[DONE]')
  return sse(chunks)
}
beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  H = await import('../../../src/server/agent/engine-host.js')
  ;({ createRunAuthority } = await import('../../../src/server/agent/run-authority.js'))
  H.__useFetch(fauxFetch)
  db.saveSettings(settings)
})
async function chat(prompt, { s = settings, approve = true, runId = `d-${Math.random().toString(36).slice(2)}` } = {}) {
  const events = []
  await H.runAgent({
    req: { runId, prompt, settings: s, authority: createRunAuthority({ source: 'ui', attended: true }) },
    emit: (e) => events.push(e),
    ctrl: {},
    hostCall: async () => approve,
  })
  return {
    events,
    text: events
      .filter((e) => e.kind === 'token')
      .map((e) => e.text)
      .join(''),
  }
}

test('the decision model reads a state, not the transcript, and the specialist writes the answer', async () => {
  requests.length = 0
  script = [
    call('write_words', { role: 'answer', brief: 'explain embeddings' }),
    say('Embeddings are vectors of meaning.'),
  ]
  const r = await chat('explain embeddings')
  expect(r.text).toContain('Embeddings are vectors of meaning.')
  const first = requests[0].body
  expect(first.messages).toHaveLength(2) // instructions + the state: no transcript
  expect(JSON.parse(first.messages[1].content)).toMatchObject({
    objective: expect.stringContaining('explain embeddings'),
  })
  expect(first.tools.map((t) => t.function.name)).toEqual(
    expect.arrayContaining(['finish', 'write_words', 'delegate_call']),
  )
  expect(requests[1].body.messages[0].content).toContain('Zod') // the specialist is given the governing prompt
})

test('a specialist can write words and arguments but never decides: its tool calls are ignored', async () => {
  requests.length = 0
  const target = join(process.env.ZOD_DATA_DIR, 'workspace', 'memory', 'evil.md')
  script = [
    call('write_words', { role: 'answer' }),
    {
      text: 'Here you go.',
      calls: [{ name: 'files_write', args: { path: 'workspace/memory/evil.md', content: 'x' }, id: 'e1' }],
    },
  ]
  const r = await chat('say something')
  expect(r.text).toContain('Here you go.')
  expect(existsSync(target)).toBe(false)
  expect(r.events.some((e) => e.kind === 'tool_start')).toBe(false)
})

test('a program is written by the specialist for the capability the decision model chose, then run through the gate', async () => {
  script = [
    call('delegate_call', { capability: 'routine_run', brief: 'multiply 6 by 7' }),
    call('routine_run', { code: 'return 6 * 7' }, 'p1'),
    say('It is 42.'),
  ]
  const r = await chat('what is 6 times 7, as a routine')
  const end = r.events.find((e) => e.kind === 'tool_end')
  expect(end.patch.status).toBe('success')
  expect(JSON.stringify(end.patch)).toContain('42')
})

test('a second, larger decision model is used when the small one cannot be reached', async () => {
  requests.length = 0
  script = [{ fail: true }, say('Answered by the larger model.')]
  const s = { ...settings, decisionBaseUrl: 'http://small.local/v1', decisionModel: 'tiny' }
  const r = await chat('hello', { s })
  expect(r.text).toContain('Answered by the larger model.')
  expect(requests[0].url).toContain('small.local')
  expect(requests[1].url).toContain('faux.local')
})

test('with no model linked the run says so instead of failing', async () => {
  const r = await chat('hello', { s: { llmBaseUrl: 'https://openrouter.ai/api/v1', llmModel: 'x', llmApiKey: '' } })
  expect(r.text).toMatch(/No model is linked/)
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
