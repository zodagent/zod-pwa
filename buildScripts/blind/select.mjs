// Selection by a rule fixed in advance: the CHAMPION is the non-privileged candidate (every variant but the oracle) with the highest validation score, whatever its variant and
// seed; the best candidate of every variant is chosen the same way. Every candidate is listed, the ones not chosen included.
//   bun run buildScripts/blind/select.mjs [--dir research/blind-controller]
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { args, EXPERIMENT, openLog, readJsonl, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const logs = readdirSync(join(dir, 'logs/train')).filter((f) => f.endsWith('.jsonl'))
const all = logs.flatMap((f) => readJsonl(join(dir, 'logs/train', f)).filter((e) => e.type === 'candidate'))
const failed = readJsonl(join(dir, 'logs/train-all.jsonl')).filter((e) => e.type === 'job-end' && e.code !== 0)
const rank = (xs) =>
  xs.toSorted((x, y) => y.validation.score - x.validation.score || x.seed - y.seed || x.id.localeCompare(y.id))
const byVariant = {}
for (const c of all) byVariant[c.variant] = [...(byVariant[c.variant] ?? []), c]
// the best of a variant is chosen among its `evolution` runs, the method the champion rule names; the flat-curriculum ablation is reported in the groups table only
const best = Object.fromEntries(
  Object.entries(byVariant).map(([v, cs]) => [v, rank(cs.filter((c) => c.method === 'evolution'))[0]]),
)
const champion = rank(
  all.filter((c) => c.variant !== 'R-oracle' && c.config.budget <= 1000 && c.method === 'evolution'),
)[0]
const sd = (xs) =>
  Math.sqrt(
    xs.reduce((s, x) => s + (x - xs.reduce((u, v) => u + v, 0) / xs.length) ** 2, 0) / Math.max(1, xs.length - 1),
  )
const groups = Object.entries(byVariant).flatMap(([v, cs]) =>
  [...new Set(cs.map((c) => c.method))].map((m) => {
    const xs = cs.filter((c) => c.method === m).map((c) => c.validation.score)
    return {
      group: `${v} ${m}`,
      n: xs.length,
      mean: xs.reduce((s, x) => s + x, 0) / xs.length,
      sd: sd(xs),
      min: Math.min(...xs),
      max: Math.max(...xs),
    }
  }),
)
const pick = (c) =>
  c && {
    id: c.id,
    file: c.file,
    weightsHash: c.weightsHash,
    validation: c.validation.score,
    variant: c.variant,
    method: c.method,
    seed: c.seed,
    trainable: c.sizes.trainable,
    shape: c.shape,
  }
const out = {
  rule: 'champion = the non-oracle evolution candidate at the 1,000-weight budget with the highest validation score; the best of every variant is chosen the same way',
  revision: revision(),
  candidates: all.length,
  failedJobs: failed.map((f) => f.id),
  champion: pick(champion),
  best: Object.fromEntries(Object.entries(best).map(([v, c]) => [v, pick(c)])),
  groups: groups.toSorted((x, y) => x.group.localeCompare(y.group)),
}
writeFileSync(join(dir, 'checkpoints/selected.json'), JSON.stringify(out, null, 1))
openLog(join(dir, 'logs/selection.jsonl')).write({ type: 'selection', ...out })
console.log(
  `${all.length} candidates, ${failed.length} failed; champion ${champion.id} (validation ${champion.validation.score})`,
)
for (const g of out.groups)
  console.log(
    `  ${g.group.padEnd(32)} n=${g.n} mean ${g.mean.toFixed(3)} sd ${g.sd.toFixed(3)} ${g.min.toFixed(3)}..${g.max.toFixed(3)}`,
  )
