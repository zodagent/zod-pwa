// Reproduction: retrain the champion from its logged configuration into a scratch folder, and compare its weights, bit for bit (after the 6-decimal rounding every checkpoint
// uses), with the champion's. A pass means the result does not depend on anything that was not recorded.
//   bun run buildScripts/strategy/reproduce.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { args, EXPERIMENT, weightsHash } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const sel = JSON.parse(readFileSync(join(dir, 'checkpoints/selected.json'), 'utf8'))
const c = sel.chosen.champion
const ck = JSON.parse(readFileSync(join(dir, c.file), 'utf8'))
const scratch = `/tmp/zod-reproduce-${c.id}`
mkdirSync(join(scratch, 'checkpoints'), { recursive: true })
for (const f of ['reference.json'])
  writeFileSync(join(scratch, 'checkpoints', f), readFileSync(join(dir, 'checkpoints', f)))
const t0 = Date.now()
const scale = ck.config.scale
const run = Bun.spawnSync(
  [
    'bun',
    'run',
    new URL('train-run.mjs', import.meta.url).pathname,
    '--arch',
    ck.arch,
    '--method',
    ck.method,
    '--seed',
    String(ck.seed),
    '--scale',
    String(scale),
    '--dir',
    scratch,
  ],
  { stdout: 'pipe', stderr: 'pipe' },
)
const again = JSON.parse(readFileSync(join(scratch, c.file), 'utf8'))
const out = {
  champion: c.id,
  command: `bun run buildScripts/strategy/train-run.mjs --arch ${ck.arch} --method ${ck.method} --seed ${ck.seed} --scale ${scale}`,
  originalHash: c.weightsHash,
  retrainedHash: weightsHash(again.weights),
  match: weightsHash(again.weights) === c.weightsHash,
  exitCode: run.exitCode,
  seconds: Math.round((Date.now() - t0) / 1000),
  sourceHashThen: ck.revision.sourceHash,
}
writeFileSync(join(dir, 'reports/reproducibility.json'), JSON.stringify(out, null, 1))
console.log(out)
