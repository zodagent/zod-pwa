// Baselines on the session game: the rules alone, the shipped System 3, the player of the first game, a random player, and a hand-written expert that replays every habit it has, renders
// every reply it may and has System 2 check an answer System 1 is unsure of. No model is called and no credit is spent.
//   bun run buildScripts/real-session-baselines.mjs [--n 100] [--base 1000] [--only rules]
import { readFileSync } from 'node:fs'
import { playSession } from '../src/client/runtime/micro/real/harness-session.js'
import { policyOf } from '../src/client/runtime/micro/real/policy.js'
import { SESSION_ACTIONS } from '../src/client/runtime/micro/real/session-policy.js'
import { rng } from '../src/client/runtime/micro/rng.js'
import { createRunner, decodeWeights } from '../src/client/runtime/micro/unified-infer.js'
import { UNIFIED_PACK } from '../src/client/runtime/micro/unified-pack.js'

const argv = process.argv.slice(2)
const flag = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d)
const n = Number(flag('n', 100))
const base = Number(flag('base', 1000))
const only = flag('only', null)
const A = Object.fromEntries(SESSION_ACTIONS.map((a, i) => [a, i]))
const shipped = createRunner(decodeWeights(UNIFIED_PACK))
const first = policyOf(
  Float64Array.from(JSON.parse(readFileSync('research/real-game/checkpoints/real-game-s3.json', 'utf8')).weights),
)
const rand = rng(11)
const expert = (_f, ctx) => {
  if (ctx.phase === 'pre') return ctx.next ? A.replay : A.continue
  if (ctx.d?.op === 'answer') {
    if ((ctx.d.pDone ?? ctx.first?.pDone ?? 1) < 0.5) return A.defer
    return A.render
  }
  return A.continue
}
/** Only the two levers that remove requests: replay every habit, render every reply it may; never a check. */
const savings = (_f, ctx) =>
  ctx.phase === 'pre' ? (ctx.next ? A.replay : A.continue) : ctx.d?.op === 'answer' ? A.render : A.continue
const players = {
  rules: null,
  shipped: (f, ctx) => (ctx.phase === 'pre' ? A.continue : shipped.step(f, ctx)),
  'first-player': (f, ctx) => (ctx.phase === 'pre' ? A.continue : first(f, ctx)),
  random: () => rand.int(SESSION_ACTIONS.length),
  expert,
  'replay-render': savings,
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
for (const [name, c] of Object.entries(players)) {
  if (only && only !== name) continue
  const rows = []
  for (let i = 0; i < n; i++) rows.push(await playSession(base + i, c))
  const tasks = rows.reduce((s, r) => s + r.tasks.length, 0)
  const sum = (f) => rows.reduce((s, r) => s + f(r), 0)
  console.log(
    `${name.padEnd(13)} correct ${(sum((r) => r.correct) / tasks).toFixed(3)}  wrong ${(sum((r) => r.tasks.filter((t) => t.outcome === 'wrong').length) / tasks).toFixed(3)}  cost/task ${(sum((r) => r.cost) / tasks).toFixed(3)}  chat req/task ${(sum((r) => r.requests.s2) / tasks).toFixed(2)}  dec req/task ${(sum((r) => r.requests.s1) / tasks).toFixed(2)}  replays/session ${mean(rows.map((r) => r.replays)).toFixed(2)}  renders/session ${mean(rows.map((r) => r.renders)).toFixed(2)}  score/task ${(sum((r) => r.score) / tasks).toFixed(3)}`,
  )
}
process.exit(0)
