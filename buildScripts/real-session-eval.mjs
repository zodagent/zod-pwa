// The confirmatory evaluation of the session player: 200 paired sessions of 8 tasks on seeds it never saw, judged by research/real-session/gates.json (committed before any training).
// Run ONCE with --set final; it locks itself. --set dev plays 60 development sessions to debug this script.
//   bun run buildScripts/real-session-eval.mjs --set dev|final [--checkpoint research/real-session/checkpoints/real-session-s1.json]
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { playSession } from '../src/client/runtime/micro/real/harness-session.js'
import { policyOf } from '../src/client/runtime/micro/real/policy.js'
import { SESSION_ACTIONS, sessionPolicyOf } from '../src/client/runtime/micro/real/session-policy.js'
import { createRunner, decodeWeights } from '../src/client/runtime/micro/unified-infer.js'
import { UNIFIED_PACK } from '../src/client/runtime/micro/unified-pack.js'

const argv = process.argv.slice(2)
const flag = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d)
const set = flag('set', 'dev')
const dir = 'research/real-session'
const checkpoint = flag('checkpoint', `${dir}/checkpoints/real-session-s1.json`)
const lock = `${dir}/logs/final-LOCK.json`
const gates = JSON.parse(readFileSync(`${dir}/gates.json`, 'utf8'))
const gatesHash = createHash('sha256')
  .update(readFileSync(`${dir}/gates.json`, 'utf8'))
  .digest('hex')
if (set === 'final') {
  if (existsSync(lock)) throw new Error('the final evaluation has already run (LOCK): it is not repeated')
  const git = (...x) =>
    Bun.spawnSync(['git', ...x])
      .stdout.toString()
      .trim()
  if (
    git(
      'status',
      '--porcelain',
      '--',
      `${dir}/gates.json`,
      checkpoint,
      'src/client/runtime/micro/real',
      'src/client/runtime/browser-hub',
    )
  )
    throw new Error('refusing the final evaluation: the gates, the champion or the code are not committed')
}
const ck = JSON.parse(readFileSync(checkpoint, 'utf8'))
const A = Object.fromEntries(SESSION_ACTIONS.map((a, i) => [a, i]))
const shipped = createRunner(decodeWeights(UNIFIED_PACK))
const first = policyOf(
  Float64Array.from(JSON.parse(readFileSync('research/real-game/checkpoints/real-game-s3.json', 'utf8')).weights),
)
const replayRender = (_f, ctx) =>
  ctx.phase === 'pre' ? (ctx.next ? A.replay : A.continue) : ctx.d?.op === 'answer' ? A.render : A.continue
const expert = (_f, ctx) => {
  if (ctx.phase === 'pre') return ctx.next ? A.replay : A.continue
  if (ctx.d?.op !== 'answer') return A.continue
  return (ctx.d.pDone ?? ctx.first?.pDone ?? 1) < 0.5 ? A.defer : A.render
}
const players = {
  new: sessionPolicyOf(Float64Array.from(ck.weights)),
  rules: null,
  shipped: (f, ctx) => (ctx.phase === 'pre' ? A.continue : shipped.step(f, ctx)),
  'first-player': (f, ctx) => (ctx.phase === 'pre' ? A.continue : first(f, ctx)),
  'replay-render': replayRender,
  expert,
}
const n = set === 'final' ? 200 : 60
const base = set === 'final' ? 500000 : 40000
let leaked = 0
const realFetch = globalThis.fetch
globalThis.fetch = () => {
  leaked++
  throw new Error('the game must not use the network')
}
const rows = Object.fromEntries(Object.keys(players).map((k) => [k, []]))
for (let i = 0; i < n; i++) for (const [k, p] of Object.entries(players)) rows[k].push(await playSession(base + i, p))
globalThis.fetch = realFetch

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const sd = (xs) => Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1))
const paired = (a, b) => {
  const d = a.map((x, i) => x - b[i])
  const ci = (1.96 * sd(d)) / Math.sqrt(d.length)
  return { mean: mean(d), lo: mean(d) - ci, hi: mean(d) + ci }
}
const COST_WEIGHT = 10
const per = (k, f) => rows[k].map((r) => f(r) / r.tasks.length) // per task, session by session
const metric = {
  correct: (r) => r.correct,
  wrong: (r) => r.tasks.filter((t) => t.outcome === 'wrong').length,
  cost: (r) => r.cost,
  chat: (r) => r.requests.s2,
  decisions: (r) => r.requests.s1,
  fitness: (r) => r.outcome - COST_WEIGHT * r.cost,
}
const vs = (a, b, m) => paired(per(a, metric[m]), per(b, metric[m]))
const rel = (a, b, m) => (mean(per(a, metric[m])) - mean(per(b, metric[m]))) / mean(per(b, metric[m]))
const repro = existsSync(`${dir}/reports/reproduce.json`)
  ? JSON.parse(readFileSync(`${dir}/reports/reproduce.json`, 'utf8')).identical === true
  : null
const correct = vs('new', 'rules', 'correct')
const wrong = vs('new', 'rules', 'wrong')
const cost = vs('new', 'rules', 'cost')
const chat = vs('new', 'rules', 'chat')
const fit = vs('new', 'replay-render', 'fitness')
const verdict = {
  S1_same_size: { pass: ck.trainable <= gates.S1_same_size.maxTrainable, trainable: ck.trainable },
  S2_equal_correctness: { ...correct, pass: correct.lo >= gates.S2_equal_correctness.lowerBoundOfDifferenceAtLeast },
  S3_no_more_wrong_answers: { ...wrong, pass: wrong.mean <= gates.S3_no_more_wrong_answers.maxExtraRate },
  S4_lower_cost: {
    ...cost,
    relative: rel('new', 'rules', 'cost'),
    pass:
      rel('new', 'rules', 'cost') <= -gates.S4_lower_cost.minRelativeReduction &&
      cost.hi < gates.S4_lower_cost.upperBoundOfDifferenceBelow,
  },
  S5_fewer_chat_requests: {
    ...chat,
    relative: rel('new', 'rules', 'chat'),
    pass:
      rel('new', 'rules', 'chat') <= -gates.S5_fewer_chat_requests.minRelativeReduction &&
      chat.hi < gates.S5_fewer_chat_requests.upperBoundOfDifferenceBelow,
  },
  S6_beats_the_hand_written_levers: {
    ...fit,
    pass: fit.lo > gates.S6_beats_the_hand_written_levers.lowerBoundOfDifferenceAbove,
  },
  S7_reproducible: { pass: repro, note: 'null means reproduce was not run' },
  S8_no_network: { requests: leaked, pass: leaked === 0 },
}
const table = Object.fromEntries(
  Object.keys(players).map((k) => [
    k,
    {
      correct: +mean(per(k, metric.correct)).toFixed(3),
      wrong: +mean(per(k, metric.wrong)).toFixed(3),
      cost: +mean(per(k, metric.cost)).toFixed(3),
      chat: +mean(per(k, metric.chat)).toFixed(2),
      decisions: +mean(per(k, metric.decisions)).toFixed(2),
      fitness: +mean(per(k, metric.fitness)).toFixed(3),
      replays: +mean(rows[k].map((r) => r.replays)).toFixed(2),
      renders: +mean(rows[k].map((r) => r.renders)).toFixed(2),
    },
  ]),
)
writeFileSync(
  `${dir}/reports-${set}.json`,
  JSON.stringify(
    {
      set,
      n,
      base,
      champion: { id: ck.id, validation: ck.validation, trainable: ck.trainable },
      gatesHash,
      table,
      verdict,
    },
    null,
    1,
  ),
)
if (set === 'final') writeFileSync(lock, JSON.stringify({ at: new Date().toISOString(), champion: ck.id, gatesHash }))
const f = (x) => (x >= 0 ? '+' : '') + x.toFixed(3)
console.log(`${set} evaluation: ${n} paired sessions of 8 tasks, champion ${ck.id} (${ck.trainable} weights)`)
for (const [k, v] of Object.entries(table))
  console.log(
    `${k.padEnd(13)} correct ${v.correct}  wrong ${v.wrong}  cost/task ${v.cost}  chat/task ${v.chat}  decisions/task ${v.decisions}  replays/session ${v.replays}  renders/session ${v.renders}  fitness ${v.fitness}`,
  )
for (const [k, v] of Object.entries(verdict))
  console.log(
    `${v.pass === null ? 'N/A ' : v.pass ? 'PASS' : 'FAIL'}  ${k}${v.mean !== undefined ? `  diff ${f(v.mean)} [${f(v.lo)}, ${f(v.hi)}]${v.relative !== undefined ? `  relative ${(v.relative * 100).toFixed(1)}%` : ''}` : ''}`,
  )
process.exit(0)
