// The whole training matrix, run in parallel from a FROZEN COPY of the source (so editing the repository while it runs cannot change what is being trained). It first tunes
// the hand-written baseline and names the reference (tune-baseline.mjs), then runs every (architecture, method, seed) of design.mjs as its own process. A run that fails is
// logged and kept, never retried silently. The log of this driver is logs/train-all.jsonl.
//   bun run buildScripts/strategy/train-all.mjs [--jobs 14] [--scale 1] [--only 1K]
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { RUNS } from './design.mjs'
import { args, EXPERIMENT, openLog, ROOT, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const scale = Number(a.scale ?? 1)
const jobsAtOnce = Number(a.jobs ?? Math.max(1, os.cpus().length - 2))
const rev = revision(ROOT)
const frozen = `/tmp/zod-strategy-frozen-${rev.sourceHash}`
rmSync(frozen, { recursive: true, force: true })
cpSync(join(ROOT, 'src/client/runtime/micro'), join(frozen, 'src/client/runtime/micro'), { recursive: true })
cpSync(join(ROOT, 'buildScripts/strategy'), join(frozen, 'buildScripts/strategy'), { recursive: true })
mkdirSync(join(dir, 'logs/train'), { recursive: true })
const log = openLog(join(dir, 'logs/train-all.jsonl'), { type: 'start', frozen, jobsAtOnce, scale, revision: rev })

const weight = { '1K': 1, '1K-stateless': 1, '4K': 1.4, '16K': 2.5 }
const jobs = [
  { id: 'tune-baseline', script: 'tune-baseline.mjs', args: ['--scale', String(scale)], cost: 1e6, needs: null },
]
for (const [arch, method, seeds, gscale] of RUNS) {
  if (a.only && a.only !== arch) continue
  for (const seed of seeds)
    jobs.push({
      id: `${arch}-${method}-s${seed}`,
      script: 'train-run.mjs',
      args: ['--arch', arch, '--method', method, '--seed', String(seed), '--scale', String(scale * gscale)],
      cost: weight[arch] * gscale * (method === 'hybrid' ? 1.6 : 1),
      needs: method === 'hybrid' ? join(dir, 'checkpoints/reference.json') : null,
    })
}
jobs.sort((x, y) => y.cost - x.cost)

const running = new Map()
let finished = 0
const launch = (job) => {
  const out = openSync(join(dir, 'logs/train', `${job.id}.stdout.txt`), 'w')
  const t0 = Date.now()
  const child = spawn('bun', ['run', join(frozen, 'buildScripts/strategy', job.script), ...job.args, '--dir', dir], {
    stdio: ['ignore', out, out],
    env: { ...process.env, ZOD_REVISION: JSON.stringify(rev) },
  })
  log.write({ type: 'job-start', id: job.id, args: job.args })
  running.set(
    job.id,
    new Promise((done) =>
      child.on('exit', (code) => {
        finished++
        log.write({ type: 'job-end', id: job.id, code, seconds: Math.round((Date.now() - t0) / 1000) })
        running.delete(job.id)
        done()
      }),
    ),
  )
}
while (jobs.length || running.size) {
  while (running.size < jobsAtOnce) {
    const k = jobs.findIndex((j) => !j.needs || existsSync(j.needs))
    if (k < 0) break
    launch(jobs.splice(k, 1)[0])
  }
  if (running.size) await Promise.race(running.values())
  else if (jobs.length) throw new Error('jobs are waiting for files that no running job will make')
}
log.write({ type: 'all-done', finished })
console.log(`all ${finished} jobs finished`)
