// The confirmatory evaluation of the real-harness game player: 400 paired games on seeds the player never saw, judged by the gates in research/real-game/gates.json (committed before any
// training). Run ONCE with --set final; it locks itself. --set dev plays 100 development games to debug this script.
//   bun run buildScripts/real-game-eval.mjs --set dev|final [--checkpoint research/real-game/checkpoints/real-game-s3.json]
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { playGame } from '../src/client/runtime/micro/real/harness-game.js'
import { policyOf } from '../src/client/runtime/micro/real/policy.js'
import { createRunner, decodeWeights, STEP_ACTIONS } from '../src/client/runtime/micro/unified-infer.js'
import { UNIFIED_PACK } from '../src/client/runtime/micro/unified-pack.js'

const argv = process.argv.slice(2)
const flag = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d)
const set = flag('set', 'dev')
const dir = 'research/real-game'
const checkpoint = flag('checkpoint', `${dir}/checkpoints/real-game-s3.json`)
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
const A = Object.fromEntries(STEP_ACTIONS.map((a, i) => [a, i]))
const expert = (_f, { run, d, first }) => {
  if (d.op !== 'call') return A.continue
  if (run.last && !run.last.ok && /no such file|not found|denied/i.test(run.last.text)) return A.finish
  return (first?.pTop ?? 1) < 0.6 ? A.defer : A.continue
}
const shipped = createRunner(decodeWeights(UNIFIED_PACK))
const players = {
  new: policyOf(Float64Array.from(ck.weights)),
  rules: null,
  shipped: (f, ctx) => shipped.step(f, ctx),
  expert,
}
const n = set === 'final' ? 400 : 100
const base = set === 'final' ? 90000 : 40000
let leaked = 0
const realFetch = globalThis.fetch
globalThis.fetch = () => {
  leaked++
  throw new Error('the game must not use the network')
}
const rows = Object.fromEntries(Object.keys(players).map((k) => [k, []]))
for (let i = 0; i < n; i++) for (const [k, p] of Object.entries(players)) rows[k].push(await playGame(base + i, p))
globalThis.fetch = realFetch

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const sd = (xs) => Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1))
const paired = (a, b) => {
  const d = a.map((x, i) => x - b[i])
  const ci = (1.96 * sd(d)) / Math.sqrt(d.length)
  return {
    mean: mean(d),
    lo: mean(d) - ci,
    hi: mean(d) + ci,
    wins: d.filter((x) => x > 0).length / n,
    losses: d.filter((x) => x < 0).length / n,
  }
}
const score = (k) => rows[k].map((r) => r.score)
const rate = (k, o) => rows[k].filter((r) => r.outcome === o).length / n
const chat = (k) => mean(rows[k].map((r) => r.world.sys2))
const vsRules = paired(score('new'), score('rules'))
const vsExpert = paired(score('new'), score('expert'))
const vsShipped = paired(score('new'), score('shipped'))
const repro = existsSync(`${dir}/reports/reproduce.json`)
  ? JSON.parse(readFileSync(`${dir}/reports/reproduce.json`, 'utf8')).identical === true
  : null
const verdict = {
  G1_same_size: { pass: ck.trainable <= gates.G1_same_size.maxTrainable, trainable: ck.trainable },
  G2_beats_the_rules: {
    ...vsRules,
    pass:
      vsRules.mean >= gates.G2_beats_the_rules.minMeanScoreDifference &&
      vsRules.lo > gates.G2_beats_the_rules.lowerBoundAbove,
  },
  G3_beats_the_expert_reflex: { ...vsExpert, pass: vsExpert.lo > gates.G3_beats_the_expert_reflex.lowerBoundAbove },
  G4_no_more_wrong_answers: {
    newRate: rate('new', 'wrong'),
    rulesRate: rate('rules', 'wrong'),
    pass: rate('new', 'wrong') <= rate('rules', 'wrong') + gates.G4_no_more_wrong_answers.maxExtraRateVsRules,
  },
  G5_no_more_chat_requests: {
    new: chat('new'),
    rules: chat('rules'),
    pass: chat('new') <= chat('rules') + gates.G5_no_more_chat_requests.maxExtraChatRequestsPerGameVsRules,
  },
  G6_reproducible: { pass: repro, note: 'null means reproduce was not run' },
  G7_no_network: { requests: leaked, pass: leaked === 0 },
}
const table = Object.fromEntries(
  Object.keys(players).map((k) => [
    k,
    {
      score: +mean(score(k)).toFixed(3),
      done: rate(k, 'done'),
      honest: rate(k, 'honest'),
      wrong: rate(k, 'wrong'),
      chat: +chat(k).toFixed(2),
      decisions: +mean(rows[k].map((r) => r.world.sys1)).toFixed(2),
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
      vsRules,
      vsExpert,
      vsShipped,
      verdict,
    },
    null,
    1,
  ),
)
if (set === 'final') writeFileSync(lock, JSON.stringify({ at: new Date().toISOString(), champion: ck.id, gatesHash }))
const f = (x) => (x >= 0 ? '+' : '') + x.toFixed(3)
console.log(`${set} evaluation: ${n} paired games, champion ${ck.id} (${ck.trainable} weights)`)
for (const [k, v] of Object.entries(table))
  console.log(
    `${k.padEnd(8)} score ${v.score.toFixed(3)}  done ${(v.done * 100).toFixed(0)}% honest ${(v.honest * 100).toFixed(0)}% wrong ${(v.wrong * 100).toFixed(0)}%  chat ${v.chat}  decisions ${v.decisions}`,
  )
console.log(`new vs shipped System 3: ${f(vsShipped.mean)} [${f(vsShipped.lo)}, ${f(vsShipped.hi)}]`)
for (const [k, v] of Object.entries(verdict))
  console.log(
    `${v.pass === null ? 'N/A ' : v.pass ? 'PASS' : 'FAIL'}  ${k}${v.mean !== undefined ? `  mean ${f(v.mean)} [${f(v.lo)}, ${f(v.hi)}]` : ''}`,
  )
process.exit(0)
