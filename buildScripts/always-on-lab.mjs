// The always-on harness game: build the best hand-written expert, train a tiny recurrent policy (imitate the expert, then evolve on the game's reward),
// keep the best candidate on validation seeds, and compare everything on seeds nobody chose by: paired differences with confidence intervals, what the
// policy does differently, and a long continuous soak run.
//   bun run micro:always-on [-- --gens 500 --candidates 3 --test 1000 --soak 200000 --pack]
// Simulation only: the numbers say how well a policy plays an invented game, not how it would do on real use.
import { writeFileSync } from 'node:fs'
import { F2, runAlwaysOn, SHAPE2 } from '../src/client/runtime/micro/always-on.js'
import { alwaysOnWorld, imitateRules, PARAMS2 } from '../src/client/runtime/micro/always-on-learn.js'
import { makeRules, SIMPLE, tuneRules } from '../src/client/runtime/micro/always-on-rules.js'
import { A, policyFrom, randomLegal } from '../src/client/runtime/micro/game.js'
import { testSeed, train } from '../src/client/runtime/micro/train.js'

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? dflt : process.argv[i + 1]
}
const gens = Number(arg('gens', 500))
const candidates = Number(arg('candidates', 3))
const nTest = Number(arg('test', 1000))
const nVal = Number(arg('val', 300))
const soak = Number(arg('soak', 200000))
const seed = Number(arg('seed', 7))
const pack = process.argv.includes('--pack')
const t0 = Date.now()
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

const rewardOn = (mk, master, n) =>
  mean(Array.from({ length: n }, (_, i) => runAlwaysOn(testSeed(master, i), mk(i)).reward))

// 1. The strongest hand-written expert, found by search on training seeds.
const tuned = tuneRules({ seed, tries: 500, episodes: 80 })
const expert = makeRules(tuned.params)
const fmt = (p) => JSON.stringify(p, (_k, v) => (typeof v === 'number' ? +v.toFixed(2) : v))
console.log(
  `policy: recurrent, ${PARAMS2} parameters, ${SHAPE2.inputs} inputs, 12 operations; training seeds even, test seeds odd`,
)
console.log(`tuned expert rules: ${fmt(tuned.params)} (${secs()})`)

// 2. Candidates: imitate the expert, then evolve on the reward. Keep the one with the best validation reward.
let weights = null
let bestVal = Number.NEGATIVE_INFINITY
let imitated = null
for (let c = 0; c < candidates; c++) {
  const start = imitateRules({ seed: seed + c, rules: expert })
  const evolved = train({
    world: alwaysOnWorld(start),
    seed: seed + 100 + c,
    generations: gens,
    pop: 64,
    episodes: 24,
    sigma: 0.03,
    over: { ticks: 160 },
  }).weights
  const val = rewardOn(() => policyFrom(evolved, 0, SHAPE2), 777, nVal)
  console.log(
    `candidate ${c}: validation reward ${val.toFixed(1)} (imitation alone ${rewardOn(() => policyFrom(start, 0, SHAPE2), 777, nVal).toFixed(1)}) (${secs()})`,
  )
  if (val > bestVal) [bestVal, weights, imitated] = [val, evolved, start]
}

// 3. The comparison on fresh seeds.
const players = {
  random: () => randomLegal(11),
  'simple rules': () => makeRules(SIMPLE),
  'tuned expert': () => expert,
  'imitation only': () => policyFrom(imitated, 0, SHAPE2),
  learned: () => policyFrom(weights, 0, SHAPE2),
}
const runs = {}
for (const [name, mk] of Object.entries(players))
  runs[name] = Array.from({ length: nTest }, (_, i) => runAlwaysOn(testSeed(31337, i), mk(i)))
const col = (name, k) => mean(runs[name].map((r) => r[k]))
const pad = (s, n) => String(s).padEnd(n)
console.log(`\n${nTest} fresh runs of 240 ticks each (about ${col('learned', 'real').toFixed(1)} real tasks per run)`)
console.log(
  `${pad('player', 16)}${['reward', 'done%', 'missed', 'falseW', 'tokens', 'busy', 'quiet%', 'refused'].map((c) => c.padStart(9)).join('')}`,
)
for (const name of Object.keys(players)) {
  const cells = [
    col(name, 'reward').toFixed(1),
    ((100 * mean(runs[name].map((r) => r.completed))) / col(name, 'real')).toFixed(1),
    col(name, 'missed').toFixed(2),
    col(name, 'falseWakes').toFixed(2),
    col(name, 'tokens').toFixed(2),
    col(name, 'busy').toFixed(0),
    (100 * col(name, 'quiet')).toFixed(0),
    col(name, 'refusals').toFixed(2),
  ]
  console.log(`${pad(name, 16)}${cells.map((c) => c.padStart(9)).join('')}`)
}
const paired = (a, b, k = 'reward') => {
  const d = runs[a].map((r, i) => r[k] - runs[b][i][k])
  const m = mean(d)
  const sd = Math.sqrt(mean(d.map((x) => (x - m) ** 2)))
  return { m, ci: (1.96 * sd) / Math.sqrt(d.length), wins: d.filter((x) => x > 0).length / d.length }
}
for (const other of ['tuned expert', 'simple rules']) {
  const p = paired('learned', other)
  console.log(
    `learned minus ${other}: ${p.m >= 0 ? '+' : ''}${p.m.toFixed(2)} reward per run (95% CI ±${p.ci.toFixed(2)}), better on ${(p.wins * 100).toFixed(0)}% of runs`,
  )
}
const tok = paired('learned', 'tuned expert', 'tokens')
console.log(`tokens per run, learned minus tuned expert: ${tok.m.toFixed(2)} (±${tok.ci.toFixed(2)})`)

// 4. What it does differently: how each policy treats alerts of each strength, and where it spends the large model, the decision model and tidying.
const isTriage = (a) => a === A.call_decision || a === A.call_llm
const isTidy = (a) => a === A.retrieve || a === A.compress

/** Count what was done with an alert nobody has examined yet, by its strength band. */
function noteAlert(alert, bands, f, a) {
  if (f[F2.hasTask] > 0.5 || f[F2.queue] === 0 || f[F2.verdict] !== 0) return
  const b = alert[bands.findIndex((x) => f[F2.alert] < x)]
  b.n++
  if (a === A.continue) b.accept++
  else if (a === A.finish) b.dismiss++
  else if (isTriage(a)) b.triage++
  else b.wait++
}

/** Count the large model, the decision model and tidying, by whether a task was in hand. */
function noteTask(t, f, a) {
  const on = f[F2.hasTask] > 0.5
  if (a === A.call_llm && on) t[f[F2.planNeeded] > 0.5 ? 'planLlm' : 'fixLlm']++
  if (a === A.call_decision && on) t.decision++
  if (isTidy(a)) t[on ? 'tidyTask' : 'tidyIdle']++
  if (a === A.change_strategy && f[F2.errStreak] > 0 && f[F2.retries] === 0) t.skipRetry++
}

function profile(mk, n) {
  const bands = [0.3, 0.5, 0.7, 1.01]
  const alert = bands.map(() => ({ n: 0, accept: 0, dismiss: 0, triage: 0, wait: 0 }))
  const t = { planLlm: 0, fixLlm: 0, decision: 0, tidyIdle: 0, tidyTask: 0, skipRetry: 0 }
  for (let i = 0; i < n; i++) {
    const base = mk(i)
    runAlwaysOn(testSeed(31337, i), (f, info) => {
      const a = base(f, info)
      noteAlert(alert, bands, f, a)
      noteTask(t, f, a)
      return a
    })
  }
  return { alert, t: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v / n])) }
}
const pe = profile(() => expert, 300)
const pl = profile(() => policyFrom(weights, 0, SHAPE2), 300)
console.log(
  '\nwhat an unexamined alert gets (share of ticks: accept / dismiss / ask decision model or LLM / wait), by alert strength',
)
const names = ['<0.3', '0.3-0.5', '0.5-0.7', '>0.7']
for (let k = 0; k < 4; k++) {
  const show = (b) =>
    ['accept', 'dismiss', 'triage', 'wait']
      .map((x) => `${x} ${((100 * b[x]) / Math.max(1, b.n)).toFixed(0)}%`.padEnd(12))
      .join('')
  console.log(`  ${pad(names[k], 8)} expert: ${show(pe.alert[k])}  learned: ${show(pl.alert[k])}`)
}
console.log('per run:               expert  learned')
for (const k of Object.keys(pe.t))
  console.log(`  ${pad(k, 20)} ${pe.t[k].toFixed(2).padStart(6)} ${pl.t[k].toFixed(2).padStart(8)}`)

// 5. 24/7: one continuous run with the policy's memory never reset, reported in windows. Nothing should drift, break or get more expensive.
if (soak > 0) {
  const every = soak / 4
  let prev = { reward: 0, completed: 0, missed: 0, falseWakes: 0, refusals: 0, quiet: 0, ticks: 0 }
  console.log(`\nsoak: one continuous run of ${soak} ticks, in four windows`)
  runAlwaysOn(99991, policyFrom(weights, 0, SHAPE2), {
    ticks: soak,
    window: every,
    onWindow: (s) => {
      const d = (k) => s[k] - prev[k]
      const quiet = (s.quiet * s.ticks - prev.quiet * prev.ticks) / every
      console.log(
        `  reward per 240 ticks ${((d('reward') / every) * 240).toFixed(1)}, completed ${d('completed')}, missed ${d('missed')}, false wake-ups ${d('falseWakes')}, refusals ${d('refusals')}, quiet ${(quiet * 100).toFixed(0)}% of ticks`,
      )
      prev = s
    },
  })
}

if (pack) {
  const file = new URL('../src/client/runtime/micro/always-on-pack.js', import.meta.url)
  const body = `// The trained always-on controller (generated by bun run micro:always-on -- --pack; do not edit). ${PARAMS2} parameters.\nexport const ALWAYS_ON_PACK = ${JSON.stringify({ protocol: 'harness-always-on.v1', parameters: PARAMS2, shape: SHAPE2, weights: Array.from(weights, (v) => +v.toFixed(6)) })}\n`
  writeFileSync(file, body)
  console.log(`\npack written to src/client/runtime/micro/always-on-pack.js (${secs()})`)
}
