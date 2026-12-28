// Shadow testing of the blind adapter on the REAL harness code (the browser hub's decision loop, tools, budget and policy host), driven end to end with scripted stand-ins for
// the two model back-ends: no real language model is called, ever. The blind controller watches every cycle through the adapter (a lab seam in the policy host), proposes an
// order and never acts. This measures the ADAPTER: which sensory signals the real harness can give the blind protocol, and what the champion says beside what the harness did.
//   bun run buildScripts/blind/shadow-lab.mjs [--sessions 150] [--dir research/blind-controller]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { ACTUAL_OP, createBlindTap } from '../../src/client/runtime/micro/blind/adapter.js'
import { featuresOf, OPS } from '../../src/client/runtime/micro/blind/protocol.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { args, EXPERIMENT, openLog, revision } from './lib.mjs'

// Nothing here may reach the network: the hub is given scripted stand-ins (fetchImpl) and the global doors are trapped and counted.
let networkAttempts = 0
for (const door of ['fetch', 'WebSocket', 'XMLHttpRequest'])
  globalThis[door] = () => {
    networkAttempts++
    throw new Error(`the shadow lab reached for ${door}`)
  }

const a = args()
const dir = a.dir ?? EXPERIMENT
const sessions = Number(a.sessions ?? 150)
const sel = JSON.parse(readFileSync(join(dir, 'checkpoints/selected.json'), 'utf8'))
const ck = JSON.parse(readFileSync(join(dir, sel.champion.file), 'utf8'))
const tap = createBlindTap({ weights: ck.weights, shape: ck.shape })
const records = []
globalThis.__zodCycleObservers = [
  (run, step, d) => {
    const row = tap.observe(run, step, d)
    if (row) records.push(row)
  },
]
const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }
const choose = (choice, probabilities, extra = {}) => ({
  ...calm,
  ...extra,
  next: { type: 'choice', choice, probabilities },
})

const TOOLS = ['zod_status', 'routine_list', 'chats_search', 'memory_recall']

/** The decision model's scripted answer for step kind `k`. */
function decisionAnswer(k, r) {
  if (k === 'ok') {
    const t = TOOLS[r.int(TOOLS.length)]
    return choose(t, { [t]: 0.9 }, { done: { type: 'noul', noul: r.next() * 0.5 } })
  }
  if (k === 'fail') return choose('fs_read', { fs_read: 0.9 })
  if (k === 'unsure') return choose('answer', { answer: 0.4, zod_status: 0.3 })
  return choose('answer', { answer: 0.95 }, { done: yes, more_to_do: no })
}

/** The chat model's scripted reply: sometimes it asks for a tool, otherwise it writes a word. */
function chatReply(body, r) {
  const wantsTool = body.tools?.length && !body.tool_choice
  const delta =
    wantsTool && r.chance(0.7)
      ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'zod_status', arguments: '{}' } }] }
      : { content: 'ok' }
  return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { status: 200 })
}

const SETTINGS = {
  llmBaseUrl: 'https://p.test/v1',
  llmModel: 'm',
  llmApiKey: 'k-key-key-key-key',
  decisionModel: 'd1',
  decisionBaseUrl: 'https://d.test/v1',
  decisionApiKey: 'd-key-d-key-d-key',
  runModelCalls: 30,
}

/** One scripted session: the decision model's answers and the chat model's replies are functions of a seeded plan, never of any language model. */
async function session(seed) {
  const r = rng(seed)
  const length = 2 + r.int(8)
  const kinds = Array.from({ length }, () => ['ok', 'ok', 'ok', 'fail', 'unsure'][r.int(5)])
  let n = 0
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      if (!u.endsWith('/decisions')) return chatReply(JSON.parse(init.body), r)
      if (JSON.parse(init.body).questions.safe) return Response.json({})
      return Response.json({ answers: decisionAnswer(n < length ? kinds[n++] : 'done', r) })
    },
  })
  await hub.handle('POST', '/api/state', '', JSON.stringify({ settings: SETTINGS }))
  await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: `s${seed}`, prompt: `scripted session ${seed}` }))
  for (let i = 0; i < 400 && hub.runner.running().length; i++) await new Promise((x) => setTimeout(x, 5))
  const rows = JSON.parse((await hub.files.read('traces/rows.json')) || '[]')
  return {
    strategist: rows.filter((x) => x.k === 'strategist'),
    cycle: rows.filter((x) => x.k === 'cycle'),
    script: kinds,
  }
}

const log = openLog(join(dir, 'logs/shadow/blind-shadow.jsonl'), {
  type: 'run',
  what: 'blind adapter on the real harness code with scripted model back-ends (no real language model)',
  sessions,
  champion: sel.champion.id,
  revision: revision(),
})
for (let s = 0; s < sessions; s++) {
  const before = records.length
  const out = await session(1000 + s)
  for (const [i, row] of records.slice(before).entries()) log.write({ type: 'record', session: s, i, ...row })
  log.write({ type: 'session', session: s, script: out.script, cycles: out.cycle.length })
}
const mean = (xs) => xs.reduce((p, q) => p + q, 0) / Math.max(1, xs.length)
const HARNESS = ['call', 'answer', 'ask', 'plan', 'defer']
const proposed = {}
const pairs = {}
for (const r of records) {
  const p = OPS[r.pOp].name
  const q = ACTUAL_OP[HARNESS[r.aOp]] ?? 'unmapped'
  proposed[p] = (proposed[p] ?? 0) + 1
  pairs[`${p} -> ${q}`] = (pairs[`${p} -> ${q}`] ?? 0) + 1
}
const report = {
  sessions,
  records: records.length,
  inputs: featuresOf('full').length,
  coverage: {
    measured: mean(records.map((r) => r.measured)),
    derived: mean(records.map((r) => r.derived)),
    assumed: mean(records.map((r) => r.assumed)),
    missing: mean(records.map((r) => r.missing)),
  },
  proposed,
  pairs,
  agreement: mean(records.filter((r) => r.agree >= 0).map((r) => r.agree)),
  networkAttempts,
}
mkdirSync(join(dir, 'reports'), { recursive: true })
writeFileSync(join(dir, 'reports/blind-shadow.json'), JSON.stringify(report, null, 1))
log.write({ type: 'report', ...report })
console.log(JSON.stringify(report, null, 1))
