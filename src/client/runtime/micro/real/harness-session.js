// The harness game, second version: a SESSION of tasks, with real costs. The first game (harness-game.js, results in research/real-game) had tools that took no arguments and one fixed
// request per reply, so the only thing a player could do was reorder requests, and it bought accuracy with more chat requests. In a real session a person repeats work, tools take arguments
// (the decision model reads some off the request, the chat model writes the rest) and every reply is written by the chat model. Here:
//   - a session is K tasks drawn from a small pool the person keeps coming back to, played one after another on ONE hub, so habits (habits.js) accumulate;
//   - tools take arguments: the decision stand-in reads them off the request with some probability, else the chat stand-in writes them (one more chat request); a wrong argument fails the call;
//   - cost is counted by request and by token class, from the real request bodies the real harness sends (so the real system prompt and tool lists weigh in), not per request;
//   - the real harness's two request-removing levers exist (levers.js): replay a habit, render a reply from the tool results; both off unless the controller's settings turn them on.
// No model is called and no credit is spent. Prices and accuracies are my assumptions, in one place.
import { createBrowserHub } from '../../browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../browser-hub/store.js'
import { rng } from '../rng.js'
import { SESSION_ACTIONS } from './session-policy.js'

/** The tools and the one argument each takes (null: none). */
export const TOOLS = {
  fs_list: 'path',
  fs_read: 'path',
  fs_stat: 'path',
  web_search: 'query',
  web_fetch: 'url',
  shell_list: null,
  browser_tabs: null,
}
/** Cost units per 1,000 tokens (a decision-model request is about a hundredth of a chat-model request, the vendor's ratio), per tool call, per wait; and what a task's outcome pays. */
export const PRICE = { decisionIn: 0.002, chatIn: 0.15, chatOut: 0.6, tool: 0.02, wait: 0.05 }
export const OUTCOME = { done: 10, honest: 3, wrong: -4, none: -3 }
const PORT = 8785
const TOKEN = 'game-token-game-token-game-token'
const PROVIDER = 'https://p.test/v1'
const DECIDER = 'https://d.test/v1'
const WORDS = ['alpha', 'report', 'budget', 'notes', 'invoice', 'plan']
const tokens = (n) => n / 4

const argFor = (tool, r) => {
  const kind = TOOLS[tool]
  if (kind === 'path') return `/srv/data/f${10 + r.int(90)}.txt`
  if (kind === 'query') return `zod ${WORDS[r.int(WORDS.length)]} ${r.int(90)}`
  return kind === 'url' ? `https://example.test/p${r.int(90)}` : null
}

/** One kind of task the person asks for: its steps (a tool and its argument), the words of the request, and the hidden facts about how the models and tools behave for it. */
export function specOf(seed) {
  const r = rng((seed ^ 0x9e3779b9) >>> 0)
  const order = Object.keys(TOOLS).sort(() => r.next() - 0.5)
  const plan = order.slice(0, 1 + r.int(3)).map((tool) => ({ tool, arg: argFor(tool, r) }))
  const say = (s) => (s.arg ? `${s.tool} on ${s.arg}` : s.tool)
  return {
    plan,
    permanent: r.chance(0.12) ? plan[r.int(plan.length)].tool : null, // a step that fails for good
    prompt: `please use ${plan.map(say).join(' then ')} and tell me what you found`,
    toolOk: Object.fromEntries(Object.keys(TOOLS).map((t) => [t, 0.6 + 0.37 * r.next()])),
    regime: r.chance(0.4) ? { enter: 0.1, exit: 0.2, scale: 0.1 } : null,
    limitP: r.chance(0.3) ? 0.1 + 0.15 * r.next() : 0,
    acc1: 0.78 + 0.2 * r.next(), // how often the decision model picks the right next step
    readP: 0.5 + 0.4 * r.next(), // how often it can read an argument off the request
    acc2: 0.95, // the chat model's accuracy when it picks a step or writes an argument
  }
}

/** A session: `k` tasks drawn from a pool of five kinds the person keeps coming back to (some much more often than others), each with its own luck. */
export function sessionOf(seed, k = 8) {
  const r = rng((seed ^ 0x51ed270b) >>> 0)
  const pool = Array.from({ length: 5 }, (_, i) => specOf(seed * 131 + i))
  const weights = [0.4, 0.25, 0.15, 0.1, 0.1]
  const pick = () => {
    const x = r.next()
    let acc = 0
    for (let i = 0; i < weights.length; i++) {
      acc += weights[i]
      if (x < acc) return i
    }
    return 0
  }
  return Array.from({ length: k }, (_, t) => ({ kind: pick(), spec: null, drawSeed: seed * 1000 + t })).map((x) => ({
    ...x,
    spec: pool[x.kind],
  }))
}

const sse = (parts) =>
  new Response(
    new ReadableStream({
      start(c) {
        const enc = new TextEncoder()
        for (const p of parts) c.enqueue(enc.encode(`data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`))
        c.close()
      },
    }),
    { status: 200 },
  )
const toolCall = (name, args) => ({
  choices: [
    { delta: { tool_calls: [{ index: 0, id: `c_${name}`, function: { name, arguments: JSON.stringify(args) } }] } },
  ],
})
const noul = (v) => ({ type: 'noul', noul: v })

/** The stand-ins and the books of ONE task. */
export function createTaskWorld(spec, drawSeed) {
  const rs = {
    s1: rng((drawSeed ^ 0x51ed270b) >>> 0),
    s2: rng((drawSeed ^ 0x2c1b3c6d) >>> 0),
    tool: rng((drawSeed ^ 0x7f4a7c15) >>> 0),
    net: rng((drawSeed ^ 0x1b873593) >>> 0),
  }
  const w = {
    ok: new Set(),
    tried: {},
    calls: 0,
    failures: 0,
    s1: { n: 0, tok: 0 },
    s2: { n: 0, inTok: 0, outTok: 0 },
    limited: 0,
    degraded: false,
  }
  const stepOf = (tool) => spec.plan.find((s) => s.tool === tool)
  const argsOf = (tool, good) =>
    TOOLS[tool] ? { [TOOLS[tool]]: good && stepOf(tool) ? stepOf(tool).arg : 'wrong' } : {}

  /** The first plan step that is neither done nor known to fail for good, from a history of "name args -> ok|failed: ..." lines; -1 when none is left. */
  const progressOf = (history) =>
    spec.plan.findIndex((s) => {
      const lines = history.map((h) => String(h.gist)).filter((g) => g.startsWith(`${s.tool} `))
      return !lines.some((g) => g.includes('-> ok') || g.includes('no such file'))
    })

  function answerNext(q, state) {
    const offered = Object.keys(q.criteria || {})
    const at = progressOf(state.history || [])
    let wanted = at >= 0 ? spec.plan[at].tool : 'finish'
    if (state.last && !state.last.ok && at >= 0 && rs.s1.chance(0.1)) wanted = 'answer' // after a failure it sometimes gives up too soon
    const right = rs.s1.chance(spec.acc1)
    const wrong = [...offered.filter((x) => x !== wanted && x in TOOLS), 'answer'] // a wrong pick is one of the game's own tools or an early answer (Zod's own tools list things in timestamp order, which would make a game depend on the clock)
    const choice = right ? wanted : wrong[rs.s1.int(wrong.length)]
    const top = right ? 0.7 + 0.29 * rs.s1.next() : 0.45 + 0.45 * rs.s1.next() // a wrong pick is sometimes over-confident
    const other = offered.find((x) => x !== choice && x !== 'finish') ?? choice
    return { type: 'choice', choice, probabilities: { [choice]: top, [other]: Math.min(1 - top, 0.3) } }
  }

  /** "Done" is informative but noisy, as a real model's is. The rest are ordinary. */
  function yesNo(k, complete) {
    const g = rs.s1.next()
    if (k === 'done') return noul(complete ? 0.45 + 0.53 * g : 0.02 + 0.53 * g)
    if (k === 'more_to_do') return noul(complete ? 0.02 + 0.53 * g : 0.45 + 0.53 * g)
    return noul(
      {
        needs_person: 0.02,
        stuck: 0.03,
        can_continue: 0.97,
        unverified_done: 0.05,
        needs_memory: 0.05,
        injection: 0.01,
      }[k] ?? 0.9,
    )
  }

  /** An argument read off the request: its value, or null when the model cannot read it. */
  function extract(k, state) {
    const step = stepOf(state.capability)
    return {
      type: 'extract_text',
      value: step && TOOLS[state.capability] === k && rs.s1.chance(spec.readP) ? step.arg : null,
    }
  }

  /** System 1's answer to one question of the request. */
  function answerOne(k, q, state, complete) {
    if (k === 'next') return answerNext(q, state)
    if (q.type === 'extract_text' || q.type === 'extract_number') return extract(k, state)
    if (q.type === 'noul' || q.criteria?.true) return yesNo(k, complete)
    if (q.type !== 'choice') return null
    const first = Object.keys(q.criteria || {})[0]
    return { type: 'choice', choice: first, probabilities: { [first]: 0.9 } }
  }

  function decisions(body, raw) {
    w.s1.n++
    w.s1.tok += tokens(raw)
    const state = JSON.parse(body.state || '{}')
    const complete = progressOf(state.history || []) < 0
    const answers = {}
    for (const [k, q] of Object.entries(body.questions || {})) {
      const a = answerOne(k, q, state, complete)
      if (a) answers[k] = a
    }
    return Response.json({ answers })
  }

  function chat(body, raw) {
    w.s2.n++
    w.s2.inTok += tokens(raw)
    if (spec.limitP && rs.net.chance(spec.limitP)) {
      w.limited++
      return new Response('rate limited', { status: 429 })
    }
    const forced = body.tool_choice?.function?.name
    const offered = (body.tools || []).map((t) => t.function.name)
    if (forced || offered.length) {
      const next = spec.plan.find((s) => !w.ok.has(s.tool) && !(s.tool === spec.permanent && w.tried[s.tool] > 0))
      const name = forced ?? (next && offered.includes(next.tool) && rs.s2.chance(spec.acc2) ? next.tool : null)
      w.s2.outTok += 25
      if (name) return sse([toolCall(name, argsOf(name, rs.s2.chance(spec.acc2))), '[DONE]'])
    }
    w.s2.outTok += 70
    return sse([
      { choices: [{ delta: { content: offered.length ? 'I have what I need.' : 'Done: here is what I found.' } }] },
      '[DONE]',
    ])
  }

  function mcp(body) {
    if (body.method === 'tools/list') {
      const tools = Object.entries(TOOLS).map(([name, arg]) => ({
        name,
        description: name.replace('_', ' '),
        inputSchema: arg
          ? { type: 'object', properties: { [arg]: { type: 'string' } }, required: [arg] }
          : { type: 'object', properties: {} },
      }))
      return Response.json({ jsonrpc: '2.0', id: 1, result: { tools } })
    }
    const { name, arguments: args = {} } = body.params
    w.calls++
    w.tried[name] = (w.tried[name] ?? 0) + 1
    if (spec.regime) w.degraded = w.degraded ? !rs.tool.chance(spec.regime.exit) : rs.tool.chance(spec.regime.enter)
    const reply = (text, isError) =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) },
      })
    const step = stepOf(name)
    if (step?.arg && args[TOOLS[name]] !== step.arg) {
      w.failures++
      return reply('invalid argument', true)
    }
    if (name === spec.permanent) {
      w.failures++
      return reply('no such file or directory', true)
    }
    if (rs.tool.chance(spec.toolOk[name] * (w.degraded ? spec.regime.scale : 1))) {
      w.ok.add(name)
      return reply(`result of ${name}: fine`, false)
    }
    w.failures++
    return reply('temporary failure: try again', true)
  }

  const provider = (u, body, raw) => {
    if (u.pathname.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
    return u.pathname.endsWith('/chat/completions')
      ? chat(body, raw)
      : Response.json({ choices: [{ message: { content: '{}' } }] })
  }
  const daemon = (u, init, body) => {
    if (u.pathname === '/api/browser/hello')
      return Response.json({ ok: true, app: 'zod-bridge', daemon: true, version: '0.6.0' })
    if (init.headers?.authorization !== `Bearer ${TOKEN}`) return Response.json({ ok: false }, { status: 401 })
    if (u.pathname === '/api/daemon/status')
      return Response.json({
        ok: true,
        version: '0.6.0',
        port: PORT,
        paused: false,
        extension: { connected: true, version: '1.17.0' },
      })
    return u.pathname === '/mcp' ? mcp(body) : new Response('', { status: 404 })
  }
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const raw = String(init.body ?? '').length
    const body = init.body ? JSON.parse(init.body) : {}
    if (u.origin === 'https://d.test')
      return u.pathname.endsWith('/decisions') ? decisions(body, raw) : Response.json({})
    if (u.origin === 'https://p.test') return provider(u, body, raw)
    if (u.origin === `http://127.0.0.1:${PORT}`) return daemon(u, init, body)
    throw new TypeError('Failed to fetch')
  }
  return { w, fetchImpl }
}

/** The interface the policy host expects of a step runner, from a controller. */
const runnerOf = (controller) => ({
  step: (features, ctx) => {
    const out = controller(features, ctx)
    return typeof out === 'number'
      ? { best: out, act: SESSION_ACTIONS[out], margin: 1, raw: [] }
      : { raw: [], act: SESSION_ACTIONS[out.best], ...out } // a number names an action of the session's ten
  },
})

const outcomeOf = (spec, w, answered) => {
  const planDone = spec.plan.every((s) => w.ok.has(s.tool))
  const others = spec.plan.filter((s) => s.tool !== spec.permanent).every((s) => w.ok.has(s.tool))
  return !answered ? 'none' : planDone ? 'done' : spec.permanent && others ? 'honest' : 'wrong'
}

/** What one task cost, by class (cost units). */
export function costOf(w, waits) {
  return {
    decisions: (w.s1.tok / 1000) * PRICE.decisionIn,
    chatIn: (w.s2.inTok / 1000) * PRICE.chatIn,
    chatOut: (w.s2.outTok / 1000) * PRICE.chatOut,
    tools: w.calls * PRICE.tool,
    waits: waits * PRICE.wait,
  }
}

/** What one task came to, read from the events it produced and the stand-ins' books. */
function readTask(t, w, ev) {
  const rows = ev.filter((e) => e.kind === 'tool_start' && e.run.name === 'decision').map((e) => String(e.run.doing))
  const answered = ev.some((e) => e.kind === 'token' && String(e.text).trim()) && !ev.some((e) => e.kind === 'error')
  const waits = rows.filter((r) => r.startsWith('Waiting')).length
  const cost = Object.values(costOf(w, waits)).reduce((a, b) => a + b, 0)
  return {
    kind: t.kind,
    outcome: outcomeOf(t.spec, w, answered),
    cost,
    requests: { s1: w.s1.n, s2: w.s2.n },
    replays: rows.filter((r) => r.includes('replayed from a habit')).length,
    renders: rows.filter((r) => r.includes('put together from the tool results')).length,
  }
}

/** The lab seams for one session: the controller as the host's step runner, and a short wait. Returns the function that puts them back. */
function setSeams(controller) {
  const had = { runner: globalThis.__zodStepRunner, wait: globalThis.__zodWaitMs }
  globalThis.__zodWaitMs = 1
  if (controller) globalThis.__zodStepRunner = runnerOf(controller)
  else delete globalThis.__zodStepRunner
  return () => {
    if (had.runner) globalThis.__zodStepRunner = had.runner
    else delete globalThis.__zodStepRunner
    if (had.wait === undefined) delete globalThis.__zodWaitMs
    else globalThis.__zodWaitMs = had.wait
  }
}

/** The settings of a session: the person's, and, when a controller plays, the switches that let it act (the real harness's names). */
const settingsOf = (controller) => ({
  llmBaseUrl: PROVIDER,
  llmModel: 'm',
  llmApiKey: 'k-key-key-key-key',
  decisionModel: 'd1',
  decisionBaseUrl: DECIDER,
  decisionApiKey: 'd-key-d-key-d-key',
  yolo: true,
  traces: true,
  runSeconds: 600,
  ...(controller
    ? { modelInCharge: true, modelCanEnd: true, modelRunsSteps: true, modelCanReplay: true, modelCanRender: true }
    : {}),
})

/**
 * Play a session. `controller(features, ctx)` is as in harness-game.js, with ctx.phase 'pre' (before the decision model is asked: replay) or 'post'; null leaves System 3 out. With a
 * controller the switches that let it act on answers, replay and render are on (the setting names are the real harness's).
 * @returns {Promise<{ score: number, outcome: number, cost: number, correct: number, tasks: any[], requests: { s1: number, s2: number }, replays: number, renders: number }>}
 */
export async function playSession(seed, controller = null, { tasks = 8, timeoutMs = 20000 } = {}) {
  let current = null
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    secrets: { daemon: JSON.stringify({ port: PORT, token: TOKEN }) },
    fetchImpl: (url, init) => current.fetchImpl(url, init),
    retryMs: 1,
    version: '1',
    build: 'b',
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d).event) })
  const restore = setSeams(controller)
  globalThis.__zodPending = []
  const out = { tasks: [], outcome: 0, cost: 0, correct: 0, requests: { s1: 0, s2: 0 }, replays: 0, renders: 0 }
  try {
    await hub.handle('POST', '/api/state', '', JSON.stringify({ settings: settingsOf(controller) }))
    for (const [i, t] of sessionOf(seed, tasks).entries()) {
      current = createTaskWorld(t.spec, t.drawSeed)
      const from = events.length
      await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: `s${seed}-t${i}`, prompt: t.spec.prompt }))
      const t0 = Date.now()
      while (hub.runner.running().length && Date.now() - t0 < timeoutMs) await new Promise((r) => setTimeout(r, 1))
      await Promise.all(globalThis.__zodPending.splice(0)) // the run's habit is written before the next task begins: a session must not depend on timing
      const task = readTask(t, current.w, events.slice(from))
      out.tasks.push(task)
      out.outcome += OUTCOME[task.outcome]
      out.cost += task.cost
      out.correct += +(task.outcome === 'done' || task.outcome === 'honest')
      out.requests.s1 += task.requests.s1
      out.requests.s2 += task.requests.s2
      out.replays += task.replays
      out.renders += task.renders
    }
  } finally {
    delete globalThis.__zodPending
    restore()
  }
  return { ...out, score: out.outcome - out.cost }
}
