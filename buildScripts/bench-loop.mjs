// The loop benchmark: the same small tasks run through the real harness under two settings, with what each cost.
//   bun run bench:loop --selftest                 no network: a scripted provider, to see that the benchmark itself runs
//   ZOD_BENCH_KEY=sk-or-... bun run bench:loop    live, with your own OpenRouter key (it is read from the environment and never printed or saved)
// Optional: ZOD_BENCH_MODEL (default openrouter/free), ZOD_BENCH_BASE (default https://openrouter.ai/api/v1), --pause <seconds> between runs (default 3), --runs <n> per task (default 1).
// "before" is the loop as it was: a 12-step cap and the chat model writing every argument (runSteps 12, decisionExtract false). "now" is the current loop.
import { createBrowserHub } from '../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../src/client/runtime/browser-hub/store.js'

const args = process.argv.slice(2)
const flag = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
const selftest = args.includes('--selftest')
const key = process.env.ZOD_BENCH_KEY || ''
if (!selftest && !key) {
  console.error('Set ZOD_BENCH_KEY to an OpenRouter key (or run with --selftest).')
  process.exit(1)
}
const base = process.env.ZOD_BENCH_BASE || 'https://openrouter.ai/api/v1'
const model = process.env.ZOD_BENCH_MODEL || 'openrouter/free'
const pause = Number(flag('--pause', 3)) * 1000
const runs = Number(flag('--runs', 1))

const TASKS = [
  { say: 'how is Zod doing right now?', expect: ['zod_status'] },
  { say: 'list my chats', expect: ['chat_manage'] },
  { say: 'which models can I use? just the ones with "free" in the name', expect: ['models_list'] },
  { say: 'remember that I like green tea', expect: ['memory_remember'] },
  { say: 'say hello in one short sentence', expect: [] },
]
const CONFIGS = {
  before: { runSteps: 12, decisionExtract: false },
  now: {},
  // Zod System 3 in charge of the step choices it can make (end, hand to the chat model, retry, wait, switch, escalate); the gate, approvals and budget stay as they are
  system3: { modelInCharge: true, modelCanEnd: true, modelRunsSteps: true },
}

// a provider that answers every request in one fixed way, for --selftest
const scripted = async (url) => {
  const u = String(url)
  if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
  if (u.endsWith('/decisions')) {
    const calm = {
      done: { type: 'noul', noul: 1 },
      more_to_do: { type: 'noul', noul: 0 },
      needs_person: { type: 'noul', noul: 0 },
      can_continue: { type: 'noul', noul: 1 },
      stuck: { type: 'noul', noul: 0 },
    }
    return Response.json({
      answers: { ...calm, next: { type: 'choice', choice: 'answer', probabilities: { answer: 0.95 } } },
    })
  }
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`, {
    status: 200,
  })
}

async function once(task, settings) {
  const m = { decisions: 0, chat: 0, forced: 0, chars: 0 }
  const real = selftest ? scripted : fetch
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const t = u.endsWith('/decisions') ? 'decisions' : u.endsWith('/chat/completions') ? 'chat' : ''
    if (t) {
      m[t]++
      m.chars += String(init.body || '').length
      if (t === 'chat' && String(init.body).includes('"tool_choice"')) m.forced++
    }
    return real(url, init)
  }
  const hub = createBrowserHub({ files: createFileStore(memoryAdapter()), fetchImpl, retryMs: 1500 })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d).event) })
  await hub.handle(
    'POST',
    '/api/state',
    '',
    JSON.stringify({
      settings: {
        llmBaseUrl: base,
        llmModel: model,
        llmApiKey: key || 'selftest-key-0000000',
        yolo: true,
        ...settings,
      },
    }),
  )
  const t0 = Date.now()
  await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'bench', prompt: task.say }))
  while (hub.runner.running().length && Date.now() - t0 < 240000) await new Promise((r) => setTimeout(r, 50))
  const ms = Date.now() - t0
  const ran = events.filter((e) => e.kind === 'tool_start' && e.run.name !== 'decision').map((e) => e.run.name)
  const failed =
    events.some((e) => e.kind === 'error') || events.some((e) => e.kind === 'tool_end' && e.patch?.status === 'error')
  const text = events
    .filter((e) => e.kind === 'token')
    .map((e) => e.text)
    .join('')
  const rows = events
    .filter((e) => e.kind === 'tool_start' && e.run.name === 'decision')
    .map((e) => String(e.run.doing))
  const s3 = rows.filter((t) => t.includes('System 3:'))
  const rightTools = task.expect.every((n) => ran.includes(n)) && (task.expect.length || !ran.length)
  return {
    done: !!text.trim() && !/rate limited|did not answer/.test(text),
    rightTools,
    failed,
    tools: ran.length,
    s3seen: s3.length,
    s3acted: s3.filter((t) => t.includes('took over')).length,
    ...m,
    tokensEst: Math.round(m.chars / 4),
    seconds: +(ms / 1000).toFixed(1),
  }
}

const rows = {}
for (const [name, settings] of Object.entries(CONFIGS)) {
  rows[name] = []
  for (const task of TASKS)
    for (let i = 0; i < runs; i++) {
      rows[name].push({ task: task.say.slice(0, 40), ...(await once(task, settings)) })
      if (!selftest) await new Promise((r) => setTimeout(r, pause))
    }
}
const sum = (list, k) => list.reduce((a, r) => a + (typeof r[k] === 'boolean' ? +r[k] : r[k]), 0)
for (const [name, list] of Object.entries(rows)) {
  console.log(`\n${name} ${JSON.stringify(CONFIGS[name])}`)
  console.table(list)
}
console.log('\ntotals')
console.table(
  Object.fromEntries(
    Object.entries(rows).map(([n, l]) => [
      n,
      {
        tasks: l.length,
        completed: sum(l, 'done'),
        rightTool: sum(l, 'rightTools'),
        failedSteps: sum(l, 'failed'),
        s3seen: sum(l, 's3seen'),
        s3acted: sum(l, 's3acted'),
        decisionCalls: sum(l, 'decisions'),
        chatCalls: sum(l, 'chat'),
        chatArgCalls: sum(l, 'forced'),
        tokensEst: sum(l, 'tokensEst'),
        seconds: +sum(l, 'seconds').toFixed(1),
      },
    ]),
  ),
)
process.exit(0)
