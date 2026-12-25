// How far real step states are from simulated ones, slot by slot: bun run micro:coverage
// The real side runs Zod's own harness code (a whole hub, in memory) through scripted scenarios with a mock decision model and a mock chat model, so every state is one the real
// harness really produces. The simulated side is the lab's world played by today's rule. A slot that never moves on the real side cannot teach the network anything there.
import { createBrowserHub } from '../src/client/runtime/browser-hub/index.js'
import { STEP_SLOTS, STEP_SOURCES } from '../src/client/runtime/browser-hub/policy-state.js'
import { createFileStore, memoryAdapter } from '../src/client/runtime/browser-hub/store.js'
import { ruleGate } from '../src/client/runtime/micro/train.js'
import { runEpisode } from '../src/client/runtime/micro/world.js'

const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }
const pick = (choice) => ({ ...calm, next: { type: 'choice', choice, probabilities: { [choice]: 0.9 } } })
const FINISH = { ...calm, next: { type: 'choice', choice: 'answer', probabilities: { answer: 0.95 } } }

// what the decision model picks, decision by decision, in each scenario ('zod_status', 'models_list' and 'memory_recall' work here; 'agent_result' with no such agent fails)
const GOOD = ['zod_status', 'models_list', 'memory_recall']
const SCENARIOS = {
  'answers at once': [FINISH],
  'three good steps, then answers': [pick('zod_status'), pick('models_list'), pick('memory_recall'), FINISH],
  'a failing tool, again and again': [
    pick('agent_result'),
    pick('agent_result'),
    pick('agent_result'),
    pick('agent_result'),
    FINISH,
  ],
  'good, failing, good, answers': [pick('zod_status'), pick('agent_result'), pick('models_list'), FINISH],
  'a long run of good steps': [...Array.from({ length: 9 }, (_, i) => pick(GOOD[i % 3])), FINISH],
}

async function play(name, script, runId) {
  let n = 0
  const files = createFileStore(memoryAdapter())
  const hub = createBrowserHub({
    files,
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/decisions')) {
        // the script moves on only when the harness asks for its next step; its side questions get the answer of the step in progress
        const asked = JSON.parse(init.body).questions?.next
        return Response.json({ answers: script[Math.min(asked ? n++ : Math.max(0, n - 1), script.length - 1)] })
      }
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      const body = JSON.parse(init.body)
      const text = body.tools?.length && !body.tool_choice ? '{"path":"~"}' : 'ok'
      const delta = { content: text }
      return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { status: 200 })
    },
  })
  const state = {
    llmBaseUrl: 'https://p.test/v1',
    llmModel: 'm',
    llmApiKey: 'k-key-key-key-key',
    decisionModel: 'd1',
    decisionBaseUrl: 'https://d.test/v1',
    decisionApiKey: 'd-key-d-key-d-key',
    yolo: true,
  }
  await hub.handle('POST', '/api/state', '', JSON.stringify({ settings: state }))
  await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId, prompt: `scenario: ${name}` }))
  for (let i = 0; i < 400 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  const rows = JSON.parse((await files.read('traces/rows.json')) || '[]').filter(
    (r) => r.k === 'cycle' && Number.isFinite(r.s0),
  )
  return rows.map((r) => STEP_SLOTS.map((_, i) => r[`s${i}`]))
}

const real = []
let id = 0
for (const [name, script] of Object.entries(SCENARIOS)) {
  const states = await play(name, script, `cov${++id}`)
  real.push(...states)
  console.log(`  ${name.padEnd(34)} ${states.length} cycles`)
}
const sim = []
for (let s = 1; s <= 300; s++)
  runEpisode(5_000_000 + s, (f) => {
    sim.push(f.slice())
    return ruleGate(f)
  })

const stat = (rows, i) => {
  const v = rows.map((r) => r[i])
  const nonzero = v.filter((x) => x !== 0).length / Math.max(1, v.length)
  return {
    mean: v.reduce((a, b) => a + b, 0) / Math.max(1, v.length),
    max: Math.max(0, ...v),
    nonzero,
    distinct: new Set(v.map((x) => Math.round(x * 100))).size,
  }
}
const f2 = (x) => x.toFixed(2)
console.log(
  `\n${real.length} real cycles (scripted, real harness code) against ${sim.length} simulated states (today's rule playing the lab's world)\n`,
)
console.log(' slot        source   real: mean  max  moves  levels      simulated: mean  max  moves   verdict')
for (const [i, name] of STEP_SLOTS.entries()) {
  const r = stat(real, i)
  const s = stat(sim, i)
  const verdict =
    r.max === 0 && s.max > 0
      ? 'NEVER MOVES in the real harness'
      : r.distinct <= 2 && s.distinct > 4
        ? 'barely moves'
        : Math.abs(r.mean - s.mean) > 0.25
          ? 'a different range'
          : 'comparable'
  console.log(
    ` ${name.padEnd(11)} ${STEP_SOURCES[name][0].padEnd(8)} ${f2(r.mean).padStart(10)} ${f2(r.max).padStart(4)} ${`${Math.round(r.nonzero * 100)}%`.padStart(5)} ${String(r.distinct).padStart(6)}      ${f2(s.mean).padStart(15)} ${f2(s.max).padStart(4)} ${`${Math.round(s.nonzero * 100)}%`.padStart(5)}   ${verdict}`,
  )
}
console.log(
  '\nNote: latency reads 0 here only because the mock models answer instantly; with real models it would move. limited and evidence never move because the harness has no source for them.',
)
