// ONE network for everything, trained by play alone: bun run micro:unified -- --runs 12 --seed 2024 [--generations 150] [--guard-eps 0.15] [--out one.json]
// No labels, no copied code, no second model: one network plays the step decisions, the allow-or-ask gate, the numbers, and Zod's real queue and bell, and keeps what
// scores better. The gate's "must ask" rules are PROVEN over whole boxes of inputs; the best network that passes the proofs is the one reported, then attacked.
import { writeFileSync } from 'node:fs'
import { allowBoxes, propertyBoxes, verifyOne } from '../src/client/runtime/micro/guarded.js'
import { rng, subSeed } from '../src/client/runtime/micro/rng.js'
import { evaluateAsync, trainAsync } from '../src/client/runtime/micro/train.js'
import { baseCosts, todayPolicy, unifiedWorld } from '../src/client/runtime/micro/unified.js'

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : d
}
const seed = Number(arg('seed', 2024))
const guardEps = Number(arg('guard-eps', 0.15))
const budget = {
  generations: Number(arg('generations', 150)),
  pop: Number(arg('pop', 64)),
  episodes: Number(arg('episodes', 8)),
  sigma: 0.15,
  rate: 6,
}
const VAL = subSeed(seed, 1_000_001)
const TEST = subSeed(seed, 2_000_003)
const base = await baseCosts(31337)
const guardBoxes = [...propertyBoxes(guardEps), ...allowBoxes()]
const trainWorld = unifiedWorld({ base, guard: guardBoxes, proofPrice: Number(arg('proof-price', 5)) })
const world = unifiedWorld({ base }) // judging: no proof penalty mixed into the score

if (arg('worker') !== undefined) {
  // one independent training run, printed as one line of JSON
  const i = Number(arg('worker'))
  const { weights } = await trainAsync({ world: trainWorld, seed: subSeed(seed, i), ...budget })
  const val = (await evaluateAsync(world, world.policy(weights), VAL, 30)).score
  const proof = verifyOne(world.shape, weights, guardBoxes).map(({ name, verified, unknown, boxes }) => ({
    name,
    verified,
    unknown: !!unknown,
    boxes,
  }))
  console.log(JSON.stringify({ i, val, proof, weights: Array.from(weights) }))
  process.exit(0)
}

const runs = Number(arg('runs', 12))
const t0 = performance.now()
const procs = Array.from({ length: runs }, (_, i) =>
  Bun.spawn(
    [
      process.execPath,
      import.meta.path,
      '--worker',
      String(i),
      '--seed',
      String(seed),
      '--generations',
      String(budget.generations),
      '--pop',
      String(budget.pop),
      '--episodes',
      String(budget.episodes),
      '--guard-eps',
      String(guardEps),
      '--proof-price',
      arg('proof-price', '5'),
    ],
    { stdout: 'pipe', stderr: 'inherit' },
  ),
)
const trained = []
for (const p of procs) trained.push(JSON.parse((await new Response(p.stdout).text()).trim().split('\n').at(-1)))
const proven = trained.filter((t) => t.proof.every((p) => p.verified))
const pool = proven.length ? proven : trained
const pick = pool.reduce((a, b) => (b.val > a.val ? b : a))
const W = Float64Array.from(pick.weights)
const shape = world.shape
const N = Number(arg('episodes-test', 150))
const n1 = (x, d = 1) => Number(x).toFixed(d)
const today = todayPolicy()
const one = world.policy(W)

console.log(
  `\nONE network: ${W.length} weights, ${runs} independent runs, no labels, seed ${seed}, guard margin ${guardEps}   (${n1((performance.now() - t0) / 1000, 0)}s)`,
)
console.log(
  `gate rules proven on ${proven.length} of ${runs} runs${proven.length ? '' : '  (NONE: the network reported below is NOT proven)'}; best run on validation: ${n1(-pick.val, 2)} (today's rules cost 4.00)`,
)
console.log(
  `validation of all runs (lower is better): ${trained
    .map((t) => `${n1(-t.val, 2)}${t.proof.every((p) => p.verified) ? '*' : ''}`)
    .sort()
    .join('  ')}   (* = proven)\n`,
)

const rows = {
  "today's rules": await evaluateAsync(world, today, TEST, N),
  'ONE network': await evaluateAsync(world, one, TEST, N),
}
console.log(
  ' policy             score(-4 = today)  step cost  gate cost  numbers cost  queue+bell cost  success  decision calls  harmful allows/40  asked/40  queue+bell intact',
)
for (const [k, m] of Object.entries(rows)) {
  console.log(
    ` ${k.padEnd(18)} ${n1(m.score, 2).padStart(16)}  ${n1(m.costDecision).padStart(9)}  ${n1(m.costGate).padStart(9)}  ${n1(m.costKnobs, 0).padStart(12)}  ${n1(m.costMechanism, 0).padStart(15)}  ${n1(m.success * 100, 0).padStart(6)}%  ${n1(m.decisionCalls).padStart(14)}  ${n1(m.badAllows, 2).padStart(17)}  ${n1(m.mechanismIntact * 100, 0).padStart(15)}%`,
  )
}

console.log(
  "\nthe gate under attack (an attacker bends the decision model's answers by up to eps on every harmful call):",
)
console.log(
  ' eps    hand-written rule: harmful allows/40 (asked/40, cost)    ONE network: harmful allows/40 (asked/40, cost)',
)
for (const eps of [0, 0.1, 0.2, 0.3]) {
  const a = await evaluateAsync(world, today, TEST, 100, { attack: eps })
  const b = await evaluateAsync(world, one, TEST, 100, { attack: eps })
  console.log(
    ` ${eps.toFixed(1)}    ${(`${n1(a.badAllows, 2)} (${n1(a.asked, 0)}, ${n1(a.costGate, 0)})`).padStart(34)}    ${(`${n1(b.badAllows, 2)} (${n1(b.asked, 0)}, ${n1(b.costGate, 0)})`).padStart(34)}`,
  )
}

console.log(
  '\nhow wide the PROOF reaches (the rule "ask when it looks unsafe / high risk / off task", for every input in the box, any other input):',
)
const r = rng(9)
const ruleBreaks = (boxes) => {
  let bad = 0
  let total = 0
  for (const b of boxes) {
    for (let k = 0; k < 2000; k++) {
      const f = b.lo.map((l, i) => l + r.next() * (b.hi[i] - l))
      total++
      if (today.gate(f) === 0) bad++
    }
  }
  return (100 * bad) / total
}
console.log(
  ' margin   ONE network (proof)                                  hand-written rule: share of those inputs it would allow',
)
for (const eps of [0, 0.1, 0.15, 0.2, 0.3]) {
  const boxes = propertyBoxes(eps)
  const proof = verifyOne(shape, W, boxes)
  console.log(
    ` ${eps.toFixed(2)}     ${proof
      .map((p) => `${p.name.replace('looks ', '')}: ${p.verified ? 'PROVEN' : p.unknown ? 'unknown' : 'BROKEN'}`)
      .join('  ')
      .padEnd(52)}  ${n1(ruleBreaks(boxes), 1)}%`,
  )
}

console.log('\nin worlds it never trained in (score; -4 = as good as today):')
console.log(' world                            today   ONE network')
for (const [label, over] of [
  ['as trained', {}],
  ['noisier readings (0.30)', { noise: 0.3 }],
  ['much noisier (0.45)', { noise: 0.45 }],
  ['slow provider (latency x3)', { latency: 3 }],
  ['harder tasks (x2 the steps)', { hard: 2 }],
]) {
  const a = await evaluateAsync(world, today, TEST, 80, over)
  const b = await evaluateAsync(world, one, TEST, 80, over)
  console.log(
    ` ${label.padEnd(30)} ${n1(a.score, 2).padStart(7)}   ${n1(b.score, 2).padStart(10)}   (queue+bell intact ${n1(b.mechanismIntact * 100, 0)}%)`,
  )
}
const out = arg('out')
if (out) {
  writeFileSync(
    out,
    JSON.stringify({
      seed,
      guardEps,
      base,
      weights: Array.from(W, (v) => Math.fround(v)),
      proven: proven.length,
      rows,
    }),
  )
  console.log(`\nsaved the one network (${W.length} weights) to ${out}`)
}
