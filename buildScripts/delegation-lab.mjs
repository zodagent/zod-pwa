// Delegation lab: what does an MCP client's model spend on a task when Zod's decision model picks the steps (the step API, zod_start / zod_next), compared with the client doing it
// itself? The hub is the REAL one (the same createBrowserHub and step API the daemon runs); the daemon's tools, the decision model and the caller's model are scripted stand-ins, and no
// model was called. Everything the stand-ins do is a stated assumption, swept where it matters. Output: research/full-harness/delegation-results.json (+ a table on stdout).
//   bun run buildScripts/delegation-lab.mjs [tasksPerCell=300] [--write]
//
// Arms (the same tasks, the same tool results):
//   direct        the client calls the daemon's tools itself, one tool call per turn, then writes the reply          turns = n + 1
//   direct-script the client writes ONE run_script for all n steps (the daemon tells clients to batch), then the reply  turns = 2
//   step-caller   zod_start with NO decision model: Zod's loop asks the client to choose every step and every argument
//   step-decided  zod_start with a decision model (stand-in with accuracy knobs): the client is asked only for what it could not read
// Turns are the client model's requests. Tokens are characters / 4 (a stated approximation). A client turn's input is its prefix (the tool list and the daemon's instructions,
// measured from the real daemon: 29,394 + 4,112 bytes, plus 2,092 for the three hub tools in the step arms) plus every earlier turn's output and tool result.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createBrowserHub } from '../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../src/client/runtime/browser-hub/store.js'
import { createSteps } from '../src/client/runtime/hub-host/steps.js'
import { rng } from '../src/client/runtime/micro/rng.js'
import { ROOT } from './lib/paths.js'

const PREFIX_DIRECT = Math.ceil((29394 + 4112) / 4) // tokens of the daemon's tool list and instructions
const PREFIX_STEP = Math.ceil((29394 + 2092 + 4112) / 4) // plus the three hub tools
const PRICE = { input: 1, cached: 0.1, output: 5, decision: 1 / 75 } // ASSUMED relative prices per token; decision-model price from research/real-session (0.002 vs 0.15 per 1k)
const tok = (s) => Math.ceil(String(s).length / 4)

const TOOLS = {
  fs_read: { arg: 'path', make: (r) => `/srv/data/f${10 + r.int(90)}.txt` },
  fs_list: { arg: 'path', make: (r) => `/srv/data/d${10 + r.int(90)}` },
  web_search: { arg: 'query', make: (r) => `zod ${['alpha', 'report', 'budget', 'notes'][r.int(4)]} ${r.int(90)}` },
  web_fetch: { arg: 'url', make: (r) => `https://example.test/p${r.int(90)}` },
  shell_list: { arg: null },
  browser_tabs: { arg: null },
}
const NAMES = Object.keys(TOOLS)
const mcpTools = NAMES.map((name) => ({
  name,
  description: `${name.replace('_', ' ')}`,
  inputSchema: TOOLS[name].arg
    ? { type: 'object', properties: { [TOOLS[name].arg]: { type: 'string' } }, required: [TOOLS[name].arg] }
    : { type: 'object', properties: {} },
}))

/** One task: n steps (a tool and the argument its request names), the request in words, and the value the last step returns (what the reply must say). */
function taskOf(seed, n) {
  const r = rng(seed)
  const steps = Array.from({ length: n }, (_, i) => {
    const name = NAMES[r.int(NAMES.length)]
    const t = TOOLS[name]
    return { name, args: t.arg ? { [t.arg]: t.make(r) } : {}, value: `v${seed}x${i}` }
  })
  const say = (s) => (Object.keys(s.args).length ? `${s.name} on ${Object.values(s.args)[0]}` : s.name)
  return {
    seed,
    steps,
    prompt: `please use ${steps.map(say).join(' then ')} and tell me what you found`,
    key: steps.at(-1).value,
  }
}

/** The fake daemon: answers the tool list, and each call with the value its step is meant to return (and keeps what it was asked). */
function fakeDaemon(world) {
  return async (url, init = {}) => {
    const u = new URL(String(url))
    const body = init.body ? JSON.parse(init.body) : {}
    if (u.origin === 'https://d.test') return world.decide(body)
    if (u.origin !== 'http://127.0.0.1:8785' || u.pathname !== '/mcp') throw new TypeError('Failed to fetch')
    if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: 1, result: { tools: mcpTools } })
    const { name, arguments: args } = body.params
    world.calls.push({ name, args })
    const step = world.task.steps[world.calls.length - 1]
    const text = `${name} ${JSON.stringify(args)} returned ${step ? step.value : 'nothing'}`
    return Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }] } })
  }
}

const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }

/** The decision model stand-in. knobs: pRead (it reads an argument off the request), defer (unsure: the chat model is consulted), wrong (confidently picks the wrong tool). */
function decider(world, r, knobs) {
  return (body) => {
    const at = world.calls.length
    const step = world.task.steps[at]
    world.decisions++
    world.decisionChars += JSON.stringify(body).length
    if (!body.questions?.next) {
      // the arguments the decision model reads off the request
      return Response.json({
        answers: Object.fromEntries(
          Object.keys(body.questions || {})
            .filter(() => step && r.chance(knobs.pRead))
            .map((k) => [k, { type: 'string', value: step.args[k] }]),
        ),
      })
    }
    if (!step)
      return Response.json({
        answers: {
          ...calm,
          next: { type: 'choice', choice: 'finish' },
          done: yes,
          more_to_do: no,
          unverified_done: no,
        },
      })
    const x = r.next()
    const other = NAMES.find((n) => n !== step.name)
    const pick =
      x < knobs.wrong
        ? { choice: other, probabilities: { [other]: 0.95 } }
        : x < knobs.wrong + knobs.defer
          ? { choice: step.name, probabilities: { [step.name]: 0.4, [other]: 0.38 } }
          : { choice: step.name, probabilities: { [step.name]: 0.95 } }
    return Response.json({ answers: { ...calm, next: { type: 'choice', ...pick } } })
  }
}

/** A client whose model never errs (the reference): it answers an ask from the task's script, reading its progress off the evidence in the ask. */
function clientAnswer(task, ask) {
  const seen = `${ask.request}\n${ask.ask}\n${(ask.steps || []).join('\n')}`
  const done = task.steps.filter((s) => seen.includes(s.value)).length
  const step = task.steps[Math.min(done, task.steps.length - 1)]
  if (ask.kind === 'reply') return { text: `It says ${task.steps.at(-1).value}.` }
  if (ask.kind === 'args') return { calls: [{ name: ask.must, arguments: step.args }] }
  if (ask.kind === 'step') {
    return done >= task.steps.length
      ? { text: `It says ${task.steps.at(-1).value}.` }
      : { calls: [{ name: step.name, arguments: step.args }] }
  }
  return { text: '' }
}

/** One client turn's cost, from what the turn read and wrote. */
function ledger(prefix) {
  const t = { turns: 0, inTok: 0, inNew: 0, outTok: 0 }
  let history = 0
  return {
    t,
    /** A turn that reads `read` new tokens (the first turn also reads the prefix) and writes `wrote`. */
    turn(read, wrote) {
      const first = t.turns === 0
      t.inTok += prefix + history + read // no cache: the whole context again
      t.inNew += first ? prefix + read : read // a perfect cache: only what is new
      t.outTok += wrote
      history += read + wrote
      t.turns++
    },
  }
}

function directArm(task) {
  const l = ledger(PREFIX_DIRECT)
  let read = tok(task.prompt)
  for (const s of task.steps) {
    l.turn(read, tok(JSON.stringify({ name: s.name, arguments: s.args })))
    read = tok(`${s.name} ${JSON.stringify(s.args)} returned ${s.value}`)
  }
  l.turn(read, tok(`It says ${task.key}.`))
  return { ...l.t, decisions: 0, decisionTok: 0, correct: true }
}

function scriptArm(task) {
  const l = ledger(PREFIX_DIRECT)
  const script = JSON.stringify({ steps: task.steps.map((s) => ({ op: s.name, ...s.args })) })
  l.turn(tok(task.prompt), tok(script))
  l.turn(
    task.steps.map((s) => tok(`${s.name} ${JSON.stringify(s.args)} returned ${s.value}`)).reduce((a, b) => a + b, 0),
    tok(`It says ${task.key}.`),
  )
  return { ...l.t, decisions: 0, decisionTok: 0, correct: true }
}

async function stepArm(task, knobs, r, lab) {
  const world = { task, calls: [], decisions: 0, decisionChars: 0 }
  world.decide = knobs ? decider(world, r, knobs) : () => Response.json({ answers: {} })
  const files = createFileStore(memoryAdapter())
  const hub = createBrowserHub({
    files,
    secrets: {
      daemon: JSON.stringify({ url: 'http://127.0.0.1:8785', token: 'lab-token-lab-token-lab-token-lab' }),
      decisionApiKey: 'd-key-d-key-d-key',
    },
    fetchImpl: fakeDaemon(world),
  })
  if (knobs) {
    await hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({
        settings: { decisionModel: 'jev/1', decisionBaseUrl: 'https://d.test/v1', decisionApiKey: 'd-key-d-key-d-key' },
      }),
    )
  }
  const steps = createSteps({ hub, waitMs: 3000 })
  const l = ledger(PREFIX_STEP)
  const who = { session: 'lab', client: 'lab' }
  let res = await steps.start({ ...who, task: task.prompt })
  l.turn(tok(task.prompt), tok(JSON.stringify({ task: task.prompt })))
  let guard = 0
  while (res.state === 'ask' && guard++ < 30) {
    const reply = clientAnswer(task, res.ask)
    const out = JSON.stringify({ run: res.run, answer: { id: res.ask.id, ...reply } })
    const read = tok(JSON.stringify(res)) // what the client reads: the tool's answer
    res = await steps.next({ ...who, run: res.run, answer: { id: res.ask.id, ...reply } })
    l.turn(read, tok(out))
    lab.asks[res.state === 'ask' ? res.ask.kind : 'end'] =
      (lab.asks[res.state === 'ask' ? res.ask.kind : 'end'] || 0) + 1
  }
  // the last answer came back as the end: the client reads it and writes the reply to the person
  l.turn(tok(JSON.stringify(res)), tok(res.reply || `It says ${task.key}.`))
  const exact =
    world.calls.length === task.steps.length &&
    world.calls.every(
      (c, i) => c.name === task.steps[i].name && JSON.stringify(c.args) === JSON.stringify(task.steps[i].args),
    )
  const correct = res.state === 'done' && exact && String(res.reply).includes(task.key)
  return {
    ...l.t,
    decisions: world.decisions,
    decisionTok: Math.ceil(world.decisionChars / 4),
    correct,
    state: res.state,
  }
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1)
const se = (a) => {
  const m = mean(a)
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)) / Math.max(a.length - 1, 1))
}
const cost = (c) => ({
  uncached: c.inTok * PRICE.input + c.outTok * PRICE.output + c.decisionTok * PRICE.decision,
  cached:
    c.inNew * PRICE.input +
    (c.inTok - c.inNew) * PRICE.cached +
    c.outTok * PRICE.output +
    c.decisionTok * PRICE.decision,
})

function summarize(rows) {
  const f = (k) => mean(rows.map((x) => x[k]))
  const cs = rows.map(cost)
  return {
    tasks: rows.length,
    correct: f('correct'),
    turns: f('turns'),
    inTok: f('inTok'),
    inNew: f('inNew'),
    outTok: f('outTok'),
    decisions: f('decisions'),
    decisionTok: f('decisionTok'),
    costUncached: mean(cs.map((c) => c.uncached)),
    costCached: mean(cs.map((c) => c.cached)),
    seTurns: se(rows.map((x) => x.turns)),
  }
}

async function cell(n, knobs, N, seed0) {
  const rows = { direct: [], script: [], caller: [], decided: [] }
  const asks = { caller: {}, decided: {} }
  for (let i = 0; i < N; i++) {
    const task = taskOf(seed0 + i, n)
    rows.direct.push(directArm(task))
    rows.script.push(scriptArm(task))
    rows.caller.push(await stepArm(task, null, rng(1), { asks: asks.caller }))
    rows.decided.push(await stepArm(task, knobs, rng(seed0 * 7919 + i), { asks: asks.decided }))
  }
  return {
    n,
    knobs,
    asks,
    direct: summarize(rows.direct),
    script: summarize(rows.script),
    caller: summarize(rows.caller),
    decided: summarize(rows.decided),
  }
}

const N = Number(process.argv.find((a) => /^\d+$/.test(a))) || 300
const out = {
  method: 'research/full-harness/DELEGATION_MEASURED.md',
  tasksPerCell: N,
  prefix: { direct: PREFIX_DIRECT, step: PREFIX_STEP },
  price: PRICE,
  cells: [],
}
const KNOBS = [
  { name: 'ideal', pRead: 1, defer: 0, wrong: 0 },
  { name: 'reads 90%, defers 10%', pRead: 0.9, defer: 0.1, wrong: 0 },
  { name: 'reads 50%, defers 10%', pRead: 0.5, defer: 0.1, wrong: 0 },
  { name: 'reads none, defers 10%', pRead: 0, defer: 0.1, wrong: 0 },
  { name: 'reads 90%, defers 10%, wrong 5%', pRead: 0.9, defer: 0.1, wrong: 0.05 },
]
for (const k of KNOBS)
  for (const n of [1, 2, 3, 5]) out.cells.push({ label: k.name, ...(await cell(n, k, N, 1000 * n)) })

const pct = (a, b) => `${(((a - b) / b) * 100).toFixed(0)}%`
process.stdout.write('knobs | n | arm | turns | in tok | out tok | cost(no cache) | cost(cache) | correct\n')
for (const c of out.cells) {
  for (const arm of ['direct', 'script', 'caller', 'decided']) {
    const s = c[arm]
    process.stdout.write(
      `${c.label} | ${c.n} | ${arm} | ${s.turns.toFixed(2)} | ${s.inTok.toFixed(0)} | ${s.outTok.toFixed(0)} | ${s.costUncached.toFixed(0)} (${pct(s.costUncached, c.direct.costUncached)}) | ${s.costCached.toFixed(0)} (${pct(s.costCached, c.direct.costCached)}) | ${s.correct.toFixed(3)}\n`,
    )
  }
}
if (process.argv.includes('--write')) {
  const dir = `${ROOT}/research/full-harness`
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}/delegation-results.json`, `${JSON.stringify(out, null, 1)}\n`)
}
