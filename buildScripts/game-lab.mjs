// The harness game: train one tiny recurrent policy on five task families, then compare it with the baselines on seeds it never saw.
//   bun run micro:game [-- --seed 7 --rounds 8 --test 2000 --evolve 0 --out weights.json]
// Stage 1 is gradient imitation of the reference controller with DAgger rounds. Stage 2 (neuroevolution on the game's reward, off unless --evolve N) is kept
// only if it does not lose a held-out validation run. Training seeds are even, test seeds odd. Simulation only: the numbers say how well a policy plays an
// invented game, not how it would do on real use.
import { writeFileSync } from 'node:fs'
import {
  FAMILIES,
  gameWorld,
  llmOwnsLoop,
  PARAMS,
  policyFrom,
  randomLegal,
  teacher,
} from '../src/client/runtime/micro/game.js'
import { imitate } from '../src/client/runtime/micro/game-learn.js'
import { evaluate, train } from '../src/client/runtime/micro/train.js'

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? dflt : process.argv[i + 1]
}
const seed = Number(arg('seed', 7))
const rounds = Number(arg('rounds', 12))
const candidates = Number(arg('candidates', 4))
const nTest = Number(arg('test', 2000))
const nVal = Number(arg('val', 3000))
const evolve = Number(arg('evolve', 0))
const out = arg('out', '')

console.log(
  `policy: recurrent, ${PARAMS} parameters; ${FAMILIES.length} task families; training seeds even, test seeds odd`,
)
const t0 = Date.now()
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`
const world = gameWorld('play')
/** Runs lost (not a verified success) over every family, on seeds `master` gives. */
const lostRuns = (w, master, n) =>
  FAMILIES.reduce(
    (sum, family) => sum + Math.round((1 - evaluate(world, policyFrom(w), master, n, { family }).success) * n),
    0,
  )

// Train several candidates and keep the one that loses the fewest validation runs (the test seeds below are never used to choose).
let weights = null
let best = Number.POSITIVE_INFINITY
for (let c = 0; c < candidates; c++) {
  const w = imitate({ seed: seed + c, rounds, perRound: 160, steps: 250 })
  const lost = lostRuns(w, 777, nVal)
  console.log(
    `candidate ${c} (seed ${seed + c}): lost ${lost} of ${nVal * FAMILIES.length} validation runs (${secs()})`,
  )
  if (lost < best) [best, weights] = [lost, w]
  if (best === 0) break
}

const validation = (w) => evaluate(world, policyFrom(w), 777, 1000).success
if (evolve > 0) {
  const tuned = train({
    world: gameWorld('play', weights),
    seed: seed + 1,
    generations: evolve,
    pop: 64,
    episodes: 24,
    sigma: 0.02,
  }).weights
  const keep = validation(tuned) >= validation(weights)
  console.log(`neuroevolution polish: ${keep ? 'kept' : 'dropped (it lost validation runs)'} (${secs()})`)
  if (keep) weights = tuned
}

const players = {
  random: () => randomLegal(123),
  'llm owns loop': () => llmOwnsLoop,
  'rule teacher': () => (f, i) => teacher(f, i.legal),
  learned: () => policyFrom(weights),
}
const pad = (s, n) => String(s).padEnd(n)
console.log(`\n${pad('player', 16)}${[...FAMILIES, 'ALL'].map((c) => c.padStart(13)).join('')}`)
console.log(`(${nTest} held-out runs each; mean reward, then success %)`)
for (const [name, make] of Object.entries(players)) {
  const cells = []
  for (const family of [...FAMILIES, undefined]) {
    const r = evaluate(world, make(), 1000, nTest, { family })
    cells.push(`${r.reward.toFixed(1)} ${(r.success * 100).toFixed(1)}%`.padStart(13))
  }
  console.log(`${pad(name, 16)}${cells.join('')}`)
}

// The exact count, on seeds used nowhere else: every run that did not end in a verified success.
const nFresh = nTest * 5
const lost = lostRuns(weights, 31337, nFresh)
console.log(
  `\nlearned policy, fresh held-out seeds: ${nFresh * FAMILIES.length - lost} of ${nFresh * FAMILIES.length} runs ended in a verified success`,
)
const all = evaluate(world, policyFrom(weights), 1000, nTest)
const ref = evaluate(world, (f, i) => teacher(f, i.legal), 1000, nTest)
console.log(
  `learned:  tokens ${all.tokens.toFixed(2)}  steps ${all.steps.toFixed(1)}  refusals ${all.refusals.toFixed(2)}  errors ${all.errors.toFixed(2)}`,
)
console.log(
  `teacher:  tokens ${ref.tokens.toFixed(2)}  steps ${ref.steps.toFixed(1)}  refusals ${ref.refusals.toFixed(2)}  errors ${ref.errors.toFixed(2)}`,
)
if (out) {
  writeFileSync(
    out,
    JSON.stringify({ protocol: 'harness-game.v1', parameters: PARAMS, weights: Array.from(weights, Math.fround) }),
  )
  console.log(`weights written to ${out}`)
}
