// Decision benchmark: how well does a model decide Zod's next step from a state?
//   bun tests/bench/decision/run.mjs --endpoint http://127.0.0.1:11434/v1 --model qwen2.5:1.5b [--key K] [--out report.json]
//   OPENROUTER_API_KEY=sk-or-... bun tests/bench/decision/run.mjs --api decisions --model typesafe/jev-1.16 --out jev.json
//   --api decisions   the model is on the Decisions API (typesafe/jev-1.16, liquid/d1.3 ...): typed questions, probabilities
//   --oracle          checks the cases and the reply mapping with a perfect scripted model (no network)
// The same cases and scoring run in the app (Settings > Decision model > Test, GET /api/models?for=benchmark), with the saved key.
import { writeFileSync } from 'node:fs'
import { benchTools, runBench } from '../../../src/engine/bench.js'
import { CASES } from '../../../src/engine/bench-cases.js'
import { decisionsT1 } from '../../../src/engine/policy/t1-decisions.js'
import { modelT1 } from '../../../src/engine/policy/t1-model.js'

const arg = (k) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
const oracle = process.argv.includes('--oracle')

const fetchOracle = async (_u, init) => {
  const state = JSON.parse(JSON.parse(init.body).messages[1].content)
  const c = CASES.find(
    (x) =>
      x.state.objective === state.objective &&
      JSON.stringify(x.state.last) === JSON.stringify(state.last) &&
      JSON.stringify(x.state.pending) === JSON.stringify(state.pending),
  )
  const name = c.expect.any[0] === 'words' ? null : c.expect.any[0]
  const args = name === 'finish' ? { say: 'done' } : name === 'ask_person' ? { text: '?' } : {}
  const delta = name
    ? { tool_calls: [{ index: 0, id: 'c', function: { name, arguments: JSON.stringify(args) } }] }
    : { content: 'ok' }
  return new Response(
    `data: ${JSON.stringify({ choices: [{ delta, finish_reason: name ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`,
  )
}

const t1 = (arg('api') === 'decisions' ? decisionsT1 : modelT1)({
  baseUrl: arg('endpoint') || (arg('api') === 'decisions' ? 'https://openrouter.ai/api/v1' : 'http://oracle.local/v1'),
  model: arg('model') || 'oracle',
  apiKey: arg('key') || process.env.OPENROUTER_API_KEY,
  fetchImpl: oracle ? fetchOracle : undefined,
  tools: benchTools,
})
const r = await runBench(t1)
console.log(`model: ${arg('model') || 'oracle'}  cases: ${r.cases}`)
for (const [k, v] of Object.entries(r.kinds))
  console.log(
    `${k.padEnd(7)} accuracy ${`${v.accuracy}%`.padStart(4)}  unusable ${`${v.unusable}%`.padStart(4)}  p50 ${v.p50} ms  p95 ${v.p95} ms`,
  )
console.log(`overall accuracy ${r.accuracy}%  unusable ${r.unusable}%  p50 ${r.p50} ms  p95 ${r.p95} ms`)
if (arg('out'))
  writeFileSync(
    arg('out'),
    JSON.stringify({ model: arg('model') || 'oracle', at: new Date().toISOString(), ...r }, null, 1),
  )
if (oracle && r.accuracy !== 100) {
  console.error(
    'the oracle disagrees with the cases:',
    r.rows.filter((x) => !x.ok),
  )
  process.exit(1)
}
