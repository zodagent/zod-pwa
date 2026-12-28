// Selection, by a rule fixed in advance: the champion is the 1K recurrent candidate (at most 1000 trainable weights) with the highest score on the VALIDATION scenarios, whatever
// method or seed made it; the best candidate of every other architecture is chosen the same way. Every candidate is listed, the ones not chosen included.
//   bun run buildScripts/strategy/select.mjs [--dir research/strategic-controller]
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { args, EXPERIMENT, openLog, readJsonl, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const logs = readdirSync(join(dir, 'logs/train')).filter((f) => f.endsWith('.jsonl'))
const all = logs.flatMap((f) => readJsonl(join(dir, 'logs/train', f)).filter((e) => e.type === 'candidate'))
const failed = readJsonl(join(dir, 'logs/train-all.jsonl')).filter((e) => e.type === 'job-end' && e.code !== 0)
const key = (c) => `${c.arch} ${c.stage}`
const rank = (list) =>
  list.toSorted((x, y) => y.validation.score - x.validation.score || x.seed - y.seed || x.id.localeCompare(y.id))
const pick = (arch, only) =>
  rank(
    all.filter(
      (c) =>
        c.arch === arch &&
        c.sizes.trainable <= (arch === '1K' || arch === '1K-stateless' ? 1000 : 1e9) &&
        (!only || only(c)),
    ),
  )[0]
const champion = pick('1K')
const chosen = { champion, '1K-stateless': pick('1K-stateless'), '4K': pick('4K'), '16K': pick('16K') }
const sd = (xs) =>
  Math.sqrt(
    xs.reduce((s, x) => s + (x - xs.reduce((u, v) => u + v, 0) / xs.length) ** 2, 0) / Math.max(1, xs.length - 1),
  )
const groups = {}
for (const c of all) groups[key(c)] = [...(groups[key(c)] ?? []), c]
const methods = Object.entries(groups).map(([k, cs]) => {
  const v = cs.map((c) => c.validation.score)
  return {
    group: k,
    n: cs.length,
    mean: v.reduce((s, x) => s + x, 0) / v.length,
    sd: sd(v),
    min: Math.min(...v),
    max: Math.max(...v),
    seeds: cs.map((c) => c.seed),
  }
})
const out = {
  rule: 'champion = the 1K recurrent candidate with the highest validation score (ties: lower seed); other architectures chosen the same way',
  revision: revision(),
  candidates: all.length,
  failedJobs: failed.map((f) => f.id),
  chosen: Object.fromEntries(
    Object.entries(chosen).map(([k, c]) => [
      k,
      c && {
        id: c.id,
        file: c.file,
        weightsHash: c.weightsHash,
        validation: c.validation.score,
        arch: c.arch,
        method: c.method,
        stage: c.stage,
        seed: c.seed,
        trainable: c.sizes.trainable,
      },
    ]),
  ),
  ranking1K: rank(all.filter((c) => c.arch === '1K'))
    .slice(0, 12)
    .map((c) => ({ id: c.id, validation: c.validation.score })),
  methods: methods.toSorted((x, y) => x.group.localeCompare(y.group)),
}
writeFileSync(join(dir, 'checkpoints/selected.json'), JSON.stringify(out, null, 1))
openLog(join(dir, 'logs/selection.jsonl')).write({ type: 'selection', ...out })
console.log(
  `${all.length} candidates, ${failed.length} failed jobs; champion ${champion.id} (validation ${champion.validation.score})`,
)
for (const m of out.methods)
  console.log(
    `  ${m.group.padEnd(48)} n=${String(m.n).padEnd(2)} mean ${m.mean.toFixed(3)} sd ${m.sd.toFixed(3)} range ${m.min.toFixed(3)}..${m.max.toFixed(3)}`,
  )
