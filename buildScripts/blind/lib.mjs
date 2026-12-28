// Shared by the blind experiment's scripts: arguments, JSONL logs, hashes, the software revision, and the validation score every candidate gets.
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { netPolicy } from '../../src/client/runtime/micro/blind/controller.js'
import { scenario, seedsOf } from '../../src/client/runtime/micro/blind/levels.js'
import { playEpisode, potential } from '../../src/client/runtime/micro/blind/run.js'
import { VALIDATION } from './design.mjs'

export const ROOT = new URL('../../', import.meta.url).pathname
export const EXPERIMENT = join(ROOT, 'research/blind-controller')

export function args(argv = process.argv.slice(2)) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue
    const next = argv[i + 1]
    out[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : next
  }
  return out
}
export const sha256 = (x) =>
  createHash('sha256')
    .update(typeof x === 'string' ? x : JSON.stringify(x))
    .digest('hex')
export const rounded = (w) => Float64Array.from(w, (v) => +v.toFixed(6))
export const weightsHash = (w) => sha256(Array.from(w, (v) => +v.toFixed(6))).slice(0, 16)

const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []
  })

/** Which code produced a result: the commit, whether the tree was clean, and a hash of the simulator, the controllers and the shared learning code. */
export function revision(root = ROOT) {
  if (process.env.ZOD_REVISION) return JSON.parse(process.env.ZOD_REVISION)
  const micro = join(root, 'src/client/runtime/micro')
  const files = [
    ...walk(join(micro, 'blind')),
    ...['rng.js', 'net.js', 'train.js', 'rnn-grad.js'].map((f) => join(micro, f)),
  ].sort()
  const sourceHash = sha256(files.map((f) => `${f.slice(root.length)}\n${readFileSync(f, 'utf8')}`).join('\0')).slice(
    0,
    16,
  )
  let commit = 'unknown'
  let dirty = null
  try {
    const run = (a) =>
      Bun.spawnSync(['git', '-C', root, ...a])
        .stdout.toString()
        .trim()
    commit = run(['rev-parse', '--short', 'HEAD'])
    dirty = run(['status', '--porcelain', '--', 'src', 'buildScripts']).length > 0
  } catch {}
  return {
    commit,
    dirty,
    sourceHash,
    files: files.length,
    bun: Bun.version,
    platform: `${process.platform}-${process.arch}`,
  }
}

export function openLog(file, header = {}) {
  mkdirSync(dirname(file), { recursive: true })
  const write = (obj) => appendFileSync(file, `${JSON.stringify({ ts: new Date().toISOString(), ...obj })}\n`)
  if (Object.keys(header).length) write(header)
  return { file, write }
}
export function openGzLog(file) {
  mkdirSync(dirname(file), { recursive: true })
  const lines = []
  return {
    file,
    write: (o) => lines.push(JSON.stringify(o)),
    close: () => writeFileSync(file, gzipSync(`${lines.join('\n')}\n`)),
    count: () => lines.length,
  }
}
export const readJsonl = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
export const readGz = (file) =>
  gunzipSync(readFileSync(file))
    .toString()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))

/** The score every candidate is chosen by: points over the points available, averaged over levels 3 to 8, on the validation scenarios (never used to train). */
export function validate(weights, shape, { n = VALIDATION.n } = {}) {
  const w = rounded(weights)
  const byLevel = {}
  for (const level of VALIDATION.levels) {
    const xs = seedsOf('val', n, VALIDATION.base).map((sd) => {
      const scn = scenario(level, sd, 'val')
      return playEpisode(scn, sd, netPolicy(w, shape)).measures.score / potential(scn)
    })
    byLevel[level] = +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(4)
  }
  const score = VALIDATION.levels.reduce((s, l) => s + byLevel[l], 0) / VALIDATION.levels.length
  return { score: +score.toFixed(4), byLevel, n, base: VALIDATION.base }
}
