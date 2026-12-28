// One training run: one architecture, one method, one seed. Logs every generation and records every candidate it makes (checkpoint + validation score), whether or not
// it turns out good. Nothing here looks at test scenarios.
//   bun run buildScripts/strategy/train-run.mjs --arch 1K --method evolution --seed 7 [--scale 1] [--dir research/strategic-controller]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { panel } from '../../src/client/runtime/micro/strategy/competitors.js'
import { evolve, imitate, learnerFor, reinforce } from '../../src/client/runtime/micro/strategy/learn.js'
import { shapeOf, sizes } from '../../src/client/runtime/micro/strategy/net-policy.js'
import { ACT_VERSION, OBS_VERSION, REWARD_VERSION } from '../../src/client/runtime/micro/strategy/schema.js'
import { ARCHS, curriculum, flat, G0, POP, TRAIN_LEVELS } from './design.mjs'
import { args, EXPERIMENT, openLog, revision, rounded, sha256, validate, weightsHash } from './lib.mjs'

const a = args()
const { arch, method } = a
const seed = Number(a.seed)
const dir = a.dir ?? EXPERIMENT
const scale = Number(a.scale ?? 1)
if (!ARCHS[arch] || !method || !Number.isInteger(seed)) throw new Error('need --arch, --method and --seed')
const shape = shapeOf(ARCHS[arch].hidden, ARCHS[arch].stateless)
const id = `${arch}-${method}-s${seed}`
const G = Math.max(2, Math.round(G0 * scale))
const t0 = performance.now()
mkdirSync(join(dir, 'checkpoints'), { recursive: true })
const config = { arch, method, seed, gens: G, pop: POP.pop, episodes: POP.episodes, scale, trainLevels: TRAIN_LEVELS }
const log = openLog(join(dir, 'logs/train', `${id}.jsonl`), {
  type: 'run',
  id,
  ...config,
  shape,
  sizes: sizes(shape),
  protocol: { obs: OBS_VERSION, act: ACT_VERSION, reward: REWARD_VERSION },
  revision: revision(),
})

const candidates = []
function keep(stage, weights, extra = {}) {
  const w = rounded(weights)
  const val = validate(w, shape)
  const cid = stage === method ? id : `${id}-${stage}`
  const file = `checkpoints/${cid}.json`
  const rec = {
    id: cid,
    arch,
    method,
    stage,
    seed,
    shape,
    sizes: sizes(shape),
    config,
    weightsHash: weightsHash(w),
    validation: val,
    ...extra,
  }
  writeFileSync(join(dir, file), JSON.stringify({ ...rec, revision: revision(), weights: Array.from(w) }))
  log.write({ type: 'candidate', ...rec, file, seconds: +((performance.now() - t0) / 1000).toFixed(1) })
  candidates.push(rec)
  console.log(`${cid}: validation ${val.score.toFixed(3)} (${weightsHash(w)})`)
}

const ev = (stages, from, sigma, k) =>
  evolve({
    shape,
    seed: seed + k,
    from,
    stages,
    sigma,
    ...POP,
    onGeneration: (stage, g, best, mean) =>
      log.write({ type: 'gen', stage, g, best: +best.toFixed(4), mean: +mean.toFixed(4) }),
  })
const rl = (from, k, lr, iterations) =>
  reinforce({
    shape,
    seed: seed + k,
    from,
    levels: TRAIN_LEVELS,
    lr,
    iterations,
    batch: 42,
    onIter: (i, loss) => log.write({ type: 'iter', i, loss: +loss.toFixed(5) }),
  })

if (method === 'evolution' || method === 'evolution-long') keep(method, ev(curriculum(G), null, 0.08, 31))
else if (method === 'evolution-flat') keep(method, ev(flat(G), null, 0.08, 31))
else if (method === 'reinforce') keep(method, rl(learnerFor(shape).initWeights(seed + 41), 43, 0.003, 400))
else if (method === 'hybrid') {
  const ref = JSON.parse(readFileSync(join(dir, 'checkpoints/reference.json'), 'utf8'))
  const teacher = panel(ref.tuned).find((x) => x.id === ref.id).make
  log.write({ type: 'teacher', id: ref.id, validation: ref.validation })
  const w0 = imitate({
    shape,
    seed,
    levels: TRAIN_LEVELS,
    teacher,
    rounds: 8,
    perRound: 70,
    steps: 150,
    lr: 0.01,
    keep: 300,
    onRound: (r, info) => log.write({ type: 'round', r, loss: +(info.loss ?? 0).toFixed(5), states: info.states }),
  })
  keep('imitation', w0, { teacher: ref.id })
  const w1 = ev(curriculum(G), w0, 0.03, 11)
  keep('imitation+evolution', w1)
  keep('imitation+evolution+reinforce', rl(w1, 23, 0.002, 300))
} else throw new Error(`unknown method ${method}`)
log.write({
  type: 'done',
  id,
  seconds: +((performance.now() - t0) / 1000).toFixed(1),
  candidates: candidates.map((c) => c.id),
  configHash: sha256(config).slice(0, 12),
})
