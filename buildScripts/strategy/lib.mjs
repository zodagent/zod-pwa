// Shared by the strategic-controller experiment scripts: argument parsing, JSONL logs, hashes, the software revision, and the validation score every candidate gets.
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { benchmark, column } from '../../src/client/runtime/micro/strategy/bench.js'
import { levelRef } from '../../src/client/runtime/micro/strategy/learn.js'
import { netPolicy, sizes } from '../../src/client/runtime/micro/strategy/net-policy.js'
import { VALIDATION } from './design.mjs'

export const ROOT = new URL('../../', import.meta.url).pathname
export const EXPERIMENT = join(ROOT, 'research/strategic-controller')

export function args(argv = process.argv.slice(2)) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[argv[i].slice(2)] = true
    else out[argv[i].slice(2)] = next
  }
  return out
}

export const sha256 = (x) =>
  createHash('sha256')
    .update(typeof x === 'string' ? x : JSON.stringify(x))
    .digest('hex')

/** The weights as deployed: rounded to 6 decimals, as the checkpoint file stores them. What is evaluated is what is saved. */
export const rounded = (w) => Float64Array.from(w, (v) => +v.toFixed(6))
export const weightsHash = (w) => sha256(Array.from(w, (v) => +v.toFixed(6))).slice(0, 16)

const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []
  })

/** Which code produced a result: the git commit and whether the tree was clean, and a hash of every source file the simulator and the controllers are made of. */
export function revision(root = ROOT) {
  if (process.env.ZOD_REVISION) return JSON.parse(process.env.ZOD_REVISION)
  const src = walk(join(root, 'src/client/runtime/micro')).sort()
  const sourceHash = sha256(src.map((f) => `${f.slice(root.length)}\n${readFileSync(f, 'utf8')}`).join('\0')).slice(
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
    files: src.length,
    bun: Bun.version,
    platform: `${process.platform}-${process.arch}`,
  }
}

/** An append-only JSONL log: one JSON object per line, never rewritten. */
export function openLog(file, header = {}) {
  mkdirSync(dirname(file), { recursive: true })
  const write = (obj) => appendFileSync(file, `${JSON.stringify({ ts: new Date().toISOString(), ...obj })}\n`)
  if (Object.keys(header).length) write(header)
  return { file, write }
}

export const readJsonl = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))

/** The yardstick for choosing among candidates: score over the default heuristic's score, averaged over levels 3 to 7, on the validation scenarios (never used to train). */
export function validate(weights, shape, { n = VALIDATION.n } = {}) {
  const w = rounded(weights)
  const res = benchmark(
    { p: () => netPolicy(w, shape) },
    { levels: VALIDATION.levels, split: 'val', n, base: VALIDATION.base },
  )
  const byLevel = Object.fromEntries(
    VALIDATION.levels.map((l) => [l, +(column(res, l, 'p').mean / levelRef(l)).toFixed(4)]),
  )
  const score = VALIDATION.levels.reduce((s, l) => s + byLevel[l], 0) / VALIDATION.levels.length
  return { score: +score.toFixed(4), byLevel, n, base: VALIDATION.base, trainable: sizes(shape).trainable }
}

/** A gzip-compressed JSONL log for the big per-episode files: lines are kept in memory and written, compressed, by close(). `zcat file.jsonl.gz` reads it. */
export function openGzLog(file) {
  mkdirSync(dirname(file), { recursive: true })
  const lines = []
  return {
    file,
    write: (obj) => lines.push(JSON.stringify(obj)),
    close: () => writeFileSync(file, gzipSync(`${lines.join('\n')}\n`)),
    count: () => lines.length,
  }
}

export const readGz = (file) =>
  gunzipSync(readFileSync(file))
    .toString()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
