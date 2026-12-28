// Shadow testing on the REAL harness code. The browser hub (the page's own agent loop: decision model, chat model, tools, budget, plans) is run end to end in bun with its
// two model back-ends replaced by scripted fakes: no real language model is called, ever (the experiment's rule), so what this measures is the ADAPTER (which signals the
// harness can give the controller, and what the controller would have said beside what the harness did), not how good the controller is at real work. The sessions are
// scripted by a seeded generator: tool calls that work, tool calls that fail, unsure decisions that go to the chat model, plans, and answers.
//   bun run buildScripts/strategy/shadow-lab.mjs [--sessions 200] [--dir research/strategic-controller]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { FEATURE_NAMES, OPS } from '../../src/client/runtime/micro/strategy/schema.js'
import { ACTUAL_OP } from '../../src/client/runtime/micro/strategy/shadow.js'
import { args, EXPERIMENT, openLog, revision } from './lib.mjs'

// Nothing here may reach the network: the hub is given scripted stand-ins for its model back-ends (fetchImpl), and the global doors are trapped and counted.
let networkAttempts = 0
for (const door of ['fetch', 'WebSocket', 'XMLHttpRequest'])
  globalThis[door] = () => {
    networkAttempts++
    throw new Error(`the shadow lab reached for ${door}`)
  }

const a = args()
const dir = a.dir ?? EXPERIMENT
const sessions = Number(a.sessions ?? 200)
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
  strategistShadow: true,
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

const log = openLog(join(dir, 'logs/shadow/shadow.jsonl'), {
  type: 'run',
  what: 'shadow test on the real harness code with scripted model back-ends (no real language model)',
  sessions,
  features: FEATURE_NAMES,
  ops: OPS.map((o) => o.name),
  revision: revision(),
})
const all = []
for (let s = 0; s < sessions; s++) {
  const out = await session(1000 + s)
  out.strategist.forEach((row, i) => {
    all.push(row)
    log.write({ type: 'record', session: s, i, ...row })
  })
  log.write({
    type: 'session',
    session: s,
    script: out.script,
    cycles: out.cycle.length,
    records: out.strategist.length,
  })
}
const mean = (xs) => xs.reduce((p, q) => p + q, 0) / Math.max(1, xs.length)
const HARNESS = ['call', 'answer', 'ask', 'plan', 'defer']
const bit = (row, lo, hi, i) =>
  Math.floor((i < 30 ? row[lo] : row[hi]) / 2 ** (i < 30 ? i : i - 30)) % 2 === 1 ? 1 : 0
const proposed = {}
const actual = {}
const pairs = {}
const verdicts = {}
for (const row of all) {
  const p = OPS[row.pOp].name
  const q = ACTUAL_OP[HARNESS[row.aOp]] ?? 'unmapped'
  proposed[p] = (proposed[p] ?? 0) + 1
  actual[q] = (actual[q] ?? 0) + 1
  pairs[`${p} -> ${q}`] = (pairs[`${p} -> ${q}`] ?? 0) + 1
  const code =
    ['', 'schema', 'illegal', 'permission', 'budget', 'rate', 'evidence', 'stuck'][row.refusal] ||
    (row.verdict === 2 ? 'held for approval' : 'accepted')
  verdicts[code] = (verdicts[code] ?? 0) + 1
}
const lat = all.map((x) => x.ms).sort((x, y) => x - y)
const inputs = FEATURE_NAMES.map((name, i) => ({
  name,
  measured: mean(all.map((r) => bit(r, 'measuredLo', 'measuredHi', i))),
  derived: mean(all.map((r) => bit(r, 'derivedLo', 'derivedHi', i))),
}))
const report = {
  sessions,
  records: all.length,
  inputs: inputs.map((x) => ({ ...x, missing: +(1 - x.measured - x.derived).toFixed(3) })),
  coverage: {
    measured: mean(all.map((x) => x.measured)),
    derived: mean(all.map((x) => x.derived)),
    missing: mean(all.map((x) => x.missing)),
  },
  proposed,
  harnessDid: actual,
  pairs,
  agreement: mean(all.filter((x) => x.agree >= 0).map((x) => x.agree)),
  verdicts,
  latencyMs: { mean: mean(lat), p50: lat[Math.floor(lat.length / 2)], p99: lat[Math.floor(lat.length * 0.99)] },
  outcomeKnown: mean(all.map((x) => +(x.prevOk >= 0))),
  networkAttempts,
}
mkdirSync(join(dir, 'reports'), { recursive: true })
writeFileSync(join(dir, 'reports/shadow.json'), JSON.stringify(report, null, 1))
log.write({ type: 'report', ...report })
console.log(JSON.stringify({ ...report, inputs: undefined }, null, 1))
