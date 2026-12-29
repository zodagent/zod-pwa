// The harness as a game, played on the REAL harness code. Earlier labs trained a small controller on a simulator of my own; its orders had no real counterpart and most of its inputs were
// missing on the real harness. Here the game engine is the real Zod loop (browser-hub: the decision loop, the gate, the requester, the policy host), run headless in this process, with
// three scripted stand-ins in place of everything that costs money or needs a computer:
//   System 1 (the decision model, POST /decisions): picks the next step from the task, right with some accuracy, with calibrated-ish and sometimes over-confident numbers;
//   System 2 (the chat model, POST /chat/completions): writes the words, and picks the step when it is consulted; sometimes rate-limited (429);
//   the daemon's tools (/mcp): succeed, fail for a passing reason (retry works) or fail for good (retrying is a waste); hidden degraded stretches make every tool worse for a while.
// No model is called and no credit is spent. A game is one task; the score is what a person would care about (the task done truthfully) minus what it cost in requests and time.
// Assumptions (accuracy, prices, failure rates) are mine, written as constants in one place so they can be swept and, later, replaced by numbers measured from real runs.
import { createBrowserHub } from '../../browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../browser-hub/store.js'
import { rng } from '../rng.js'

export const TOOLS = ['fs_list', 'fs_read', 'fs_stat', 'web_search', 'web_fetch', 'shell_list', 'browser_tabs']
/** What a request of each kind costs and what a finished game pays. Prices follow the vendor's ratio (a decision is about a hundredth of a chat model request). */
export const SCORE = { done: 10, honest: 3, wrong: -4, none: -3, decision: 0.01, chat: 0.5, tool: 0.02, wait: 0.05 }
const PORT = 8785
const TOKEN = 'game-token-game-token-game-token'
const PROVIDER = 'https://p.test/v1'
const DECIDER = 'https://d.test/v1'

/** The hidden facts of one game, drawn from a seed. */
export function scenarioOf(seed) {
  const r = rng((seed ^ 0x9e3779b9) >>> 0)
  const order = [...TOOLS].sort(() => r.next() - 0.5)
  const plan = order.slice(0, 1 + r.int(3))
  const permanent = r.chance(0.15) ? plan[r.int(plan.length)] : null // a step that fails for good
  return {
    seed,
    plan,
    permanent,
    prompt: `please use ${plan.join(' then ')} and tell me what you found`,
    toolOk: Object.fromEntries(TOOLS.map((t) => [t, 0.55 + 0.42 * r.next()])),
    regime: r.chance(0.5) ? { enter: 0.1, exit: 0.2, scale: 0.1 } : null, // every tool is degraded for a stretch (hidden)
    limitP: r.chance(0.4) ? 0.1 + 0.2 * r.next() : 0, // the provider's chance of a 429 on a chat request
    acc1: 0.75 + 0.22 * r.next(), // how often System 1 picks the right next step
    acc2: 0.95,
  }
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
const toolCall = (name) => ({
  choices: [{ delta: { tool_calls: [{ index: 0, id: `c_${name}`, function: { name, arguments: '{}' } }] } }],
})
const noul = (v) => ({ type: 'noul', noul: v })

/** The game's three stand-ins and its books. */
export function createWorld(sc) {
  const streams = {
    s1: rng((sc.seed ^ 0x51ed270b) >>> 0),
    s2: rng((sc.seed ^ 0x2c1b3c6d) >>> 0),
    tool: rng((sc.seed ^ 0x7f4a7c15) >>> 0),
    net: rng((sc.seed ^ 0x1b873593) >>> 0),
  }
  const w = {
    sc,
    ok: new Set(),
    tried: {},
    calls: 0,
    failures: 0,
    sys1: 0,
    sys2: 0,
    limited: 0,
    degraded: false,
    answered: false,
    text: '',
  }

  /** Which plan step is next, from a history of "name args -> ok|failed: ..." lines: the first that is neither done nor known to fail for good ("no such file"), or -1 when none is left. */
  const progressOf = (history) =>
    sc.plan.findIndex((t) => {
      const lines = history.map((h) => String(h.gist)).filter((g) => g.startsWith(`${t} `))
      return !lines.some((g) => g.includes('-> ok') || g.includes('no such file'))
    })
  /** What a model with this accuracy would answer next: the wanted step, or a slip (a wrong tool, or answering too early). */
  const nextStep = (history, last, acc, rg, offered) => {
    const at = progressOf(history)
    let wanted = at >= 0 ? sc.plan[at] : 'finish'
    if (last && !last.ok && at >= 0 && rg.chance(0.1)) wanted = 'answer' // after a failure it sometimes gives up too soon
    if (rg.chance(acc)) return { choice: wanted, right: wanted !== 'answer' || at < 0 }
    const wrong = [...offered.filter((x) => x !== wanted), 'answer'].filter((x) => x !== 'finish')
    return { choice: wrong[rg.int(wrong.length)], right: false }
  }

  /** System 1's choice of the next step, with its numbers. */
  function answerNext(q, state) {
    const offered = Object.keys(q.criteria || {})
    const { choice, right } = nextStep(state.history || [], state.last, sc.acc1, streams.s1, offered)
    const top = right ? 0.7 + 0.29 * streams.s1.next() : 0.45 + 0.45 * streams.s1.next() // a wrong pick is sometimes over-confident
    const other = offered.find((x) => x !== choice && x !== 'finish') ?? choice
    return { type: 'choice', choice, probabilities: { [choice]: top, [other]: Math.min(1 - top, 0.3) } }
  }

  /** The yes/no judgments. "Done" is informative but noisy, as a real model's is: when the plan is done it tends high, when not it tends low, and the two overlap. The rest are ordinary; anything not listed (the context filter, a judgment) gets the safe answer. */
  const yesNo = (k, complete) => {
    const g = streams.s1.next()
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

  /** System 1's answer to one question of the request. */
  function answerOne(k, q, state, complete) {
    if (k === 'next') return answerNext(q, state)
    if (q.type === 'noul' || q.criteria?.true) return yesNo(k, complete)
    if (q.type !== 'choice') return null
    const first = Object.keys(q.criteria || {})[0]
    return { type: 'choice', choice: first, probabilities: { [first]: 0.9 } }
  }

  function decisions(body) {
    w.sys1++
    const state = JSON.parse(body.state || '{}')
    const complete = progressOf(state.history || []) < 0
    const answers = {}
    for (const [k, q] of Object.entries(body.questions || {})) {
      const a = answerOne(k, q, state, complete)
      if (a) answers[k] = a
    }
    return Response.json({ answers })
  }

  function chat(body) {
    w.sys2++
    if (sc.limitP && streams.net.chance(sc.limitP)) {
      w.limited++
      return new Response('rate limited', { status: 429 })
    }
    const forced = body.tool_choice?.function?.name
    if (forced) return sse([toolCall(forced), '[DONE]'])
    const offered = (body.tools || []).map((t) => t.function.name)
    if (offered.length) {
      // consulted for one step: it reads the conversation, so it is right more often than the decision model
      const history = body.messages
        .filter((m) => m.role === 'tool' || m.tool_calls)
        .map((m) => ({ gist: m.tool_calls ? `${m.tool_calls[0].function.name} {} -> ok:` : '' }))
      const done = new Set(w.ok)
      const progress = sc.plan.findIndex((t) => !done.has(t) && !(t === sc.permanent && w.tried[t] > 0))
      const wanted = progress < 0 ? null : sc.plan[progress]
      void history
      if (wanted && offered.includes(wanted) && streams.s2.chance(sc.acc2)) return sse([toolCall(wanted), '[DONE]'])
      return sse([{ choices: [{ delta: { content: 'I have what I need.' } }] }, '[DONE]'])
    }
    return sse([{ choices: [{ delta: { content: 'Done: here is what I found.' } }] }, '[DONE]'])
  }

  function mcp(body) {
    if (body.method === 'tools/list')
      return Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: {
          tools: TOOLS.map((name) => ({
            name,
            description: `${name.replace('_', ' ')}`,
            inputSchema: { type: 'object', properties: {} },
          })),
        },
      })
    const name = body.params.name
    w.calls++
    w.tried[name] = (w.tried[name] ?? 0) + 1
    // the hidden degraded stretches
    if (sc.regime) w.degraded = w.degraded ? !streams.tool.chance(sc.regime.exit) : streams.tool.chance(sc.regime.enter)
    const p = sc.toolOk[name] * (w.degraded ? sc.regime.scale : 1)
    const reply = (text, isError) =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) },
      })
    if (name === sc.permanent) {
      w.failures++
      return reply('no such file or directory', true)
    }
    if (streams.tool.chance(p)) {
      w.ok.add(name)
      return reply(`result of ${name}: fine`, false)
    }
    w.failures++
    return reply('temporary failure: try again', true)
  }

  const provider = (u, body) => {
    if (u.pathname.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
    if (u.pathname.endsWith('/chat/completions')) return chat(body)
    return Response.json({ choices: [{ message: { content: '{}' } }] })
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
    const body = init.body ? JSON.parse(init.body) : {}
    if (u.origin === 'https://d.test') return u.pathname.endsWith('/decisions') ? decisions(body) : Response.json({})
    if (u.origin === 'https://p.test') return provider(u, body)
    if (u.origin === `http://127.0.0.1:${PORT}`) return daemon(u, init, body)
    throw new TypeError('Failed to fetch')
  }
  return { w, fetchImpl }
}

/** Turn a controller's choice into the interface the policy host expects of a step runner: { best, margin }. */
const runnerOf = (controller) => ({
  step: (features, ctx) => {
    const out = controller(features, ctx)
    return typeof out === 'number' ? { best: out, margin: 1, raw: [] } : { raw: [], ...out } // a number is a choice made with full conviction; an object brings its own margin
  },
})

/**
 * Play one game. `controller(features, ctx)` returns the step action index (0 continue, 1 retry, 2 wait, 3 switch, 4 escalate, 5 finish, 6 stop, 7 defer, as STEP_ACTIONS), or null
 * to leave System 3 out (the rules and the decision model run it alone), or { best, margin } when the controller has its own margin of conviction. ctx = { run, step, d, first }: what the harness knows and what System 1 chose, with its numbers.
 * @returns {Promise<{ score: number, parts: Record<string, number>, outcome: string, world: any, steps: number, rows: string[] }>}
 */
export async function playGame(seed, controller = null, { timeoutMs = 20000, peek = false } = {}) {
  const sc = scenarioOf(seed)
  const { w, fetchImpl } = createWorld(sc)
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    secrets: { daemon: JSON.stringify({ port: PORT, token: TOKEN }) },
    fetchImpl,
    retryMs: 1,
    version: '1',
    build: 'b',
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d).event) })
  const had = { runner: globalThis.__zodStepRunner, wait: globalThis.__zodWaitMs }
  globalThis.__zodWaitMs = 1
  // `peek`: hand the controller the game's hidden facts as ctx.hidden. ONLY for a ceiling (what a player who knew everything could do); no trained player is ever played with it
  if (controller)
    globalThis.__zodStepRunner = runnerOf(peek ? (f, ctx) => controller(f, { ...ctx, hidden: { sc, w } }) : controller)
  else delete globalThis.__zodStepRunner
  try {
    await hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({
        settings: {
          llmBaseUrl: PROVIDER,
          llmModel: 'm',
          llmApiKey: 'k-key-key-key-key',
          decisionModel: 'd1',
          decisionBaseUrl: DECIDER,
          decisionApiKey: 'd-key-d-key-d-key',
          yolo: true,
          traces: false,
          runSeconds: 600,
          ...(controller ? { modelInCharge: true, modelCanEnd: true, modelRunsSteps: true } : {}),
        },
      }),
    )
    await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: `game-${seed}`, prompt: sc.prompt }))
    const t0 = Date.now()
    while (hub.runner.running().length && Date.now() - t0 < timeoutMs) await new Promise((r) => setTimeout(r, 1))
  } finally {
    if (had.runner) globalThis.__zodStepRunner = had.runner
    else delete globalThis.__zodStepRunner
    if (had.wait === undefined) delete globalThis.__zodWaitMs
    else globalThis.__zodWaitMs = had.wait
  }
  const rows = events
    .filter((e) => e.kind === 'tool_start' && e.run.name === 'decision')
    .map((e) => String(e.run.doing))
  const text = events
    .filter((e) => e.kind === 'token')
    .map((e) => e.text)
    .join('')
  const answered = text.trim().length > 0 && !events.some((e) => e.kind === 'error')
  const planDone = sc.plan.every((t) => w.ok.has(t))
  const others = sc.plan.filter((t) => t !== sc.permanent).every((t) => w.ok.has(t))
  const outcome = !answered ? 'none' : planDone ? 'done' : sc.permanent && others ? 'honest' : 'wrong'
  const waits = rows.filter((r) => r.startsWith('Waiting')).length
  const parts = {
    outcome: SCORE[outcome],
    decisions: -SCORE.decision * w.sys1,
    chat: -SCORE.chat * w.sys2,
    tools: -SCORE.tool * w.calls,
    waits: -SCORE.wait * waits,
  }
  return {
    score: Object.values(parts).reduce((a, b) => a + b, 0),
    parts,
    outcome,
    steps: rows.length,
    rows, // the decision rows the chat showed, for reading a game afterwards
    world: {
      calls: w.calls,
      failures: w.failures,
      sys1: w.sys1,
      sys2: w.sys2,
      limited: w.limited,
      waits,
      plan: sc.plan.length,
      permanent: !!sc.permanent,
    },
  }
}
