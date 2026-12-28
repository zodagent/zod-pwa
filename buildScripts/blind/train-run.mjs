// One training run: one sensory variant, one method, one seed. Logs every generation and records every candidate (checkpoint + validation score), good or not.
//   bun run buildScripts/blind/train-run.mjs --variant R-full --method evolution --seed 7 [--scale 1] [--dir research/blind-controller]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { shapeFor, sizeOf } from '../../src/client/runtime/micro/blind/controller.js'
import { ACT_VERSION, SENSE_VERSION } from '../../src/client/runtime/micro/blind/protocol.js'
import { curriculum, flat, G0, POP, VARIANTS } from './design.mjs'
import { evolve } from './learn.js'
import { args, EXPERIMENT, openLog, revision, rounded, sha256, validate, weightsHash } from './lib.mjs'

const a = args()
const { variant, method } = a
const seed = Number(a.seed)
const dir = a.dir ?? EXPERIMENT
const scale = Number(a.scale ?? 1)
const spec = VARIANTS[variant]
if (!spec || !method || !Number.isInteger(seed)) throw new Error('need --variant, --method and --seed')
const shape = shapeFor(spec.sense, { stateless: spec.stateless, budget: spec.budget })
const id = `${variant}-${method}-s${seed}`
const G = Math.max(2, Math.round(G0 * scale))
const t0 = performance.now()
mkdirSync(join(dir, 'checkpoints'), { recursive: true })
const config = {
  variant,
  method,
  seed,
  gens: G,
  pop: POP.pop,
  episodes: POP.episodes,
  scale,
  sense: spec.sense,
  stateless: spec.stateless,
  budget: spec.budget,
}
const log = openLog(join(dir, 'logs/train', `${id}.jsonl`), {
  type: 'run',
  id,
  ...config,
  shape,
  sizes: sizeOf(shape),
  protocol: { sense: SENSE_VERSION, act: ACT_VERSION },
  revision: revision(),
})

const stages = method === 'evolution-flat' ? flat(G) : curriculum(G)
const w = rounded(
  evolve({
    shape,
    seed: seed + 31,
    stages,
    ...POP,
    onGeneration: (stage, g, best, mean) =>
      log.write({ type: 'gen', stage, g, best: +best.toFixed(4), mean: +mean.toFixed(4) }),
  }),
)
const validation = validate(w, shape)
const rec = { id, variant, method, seed, shape, sizes: sizeOf(shape), config, weightsHash: weightsHash(w), validation }
writeFileSync(
  join(dir, `checkpoints/${id}.json`),
  JSON.stringify({ ...rec, revision: revision(), weights: Array.from(w) }),
)
log.write({
  type: 'candidate',
  ...rec,
  file: `checkpoints/${id}.json`,
  seconds: +((performance.now() - t0) / 1000).toFixed(1),
})
log.write({
  type: 'done',
  id,
  seconds: +((performance.now() - t0) / 1000).toFixed(1),
  configHash: sha256(config).slice(0, 12),
})
console.log(`${id}: validation ${validation.score} (${rec.weightsHash})`)
