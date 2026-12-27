// Feature importance for the trained 1K controller: set one input at a time to a neutral value (its value in an empty slot, 0) and measure the loss of score on validation
// scenarios. An input whose removal costs nothing is redundant for this policy in this game; one whose removal costs a lot is carrying the decisions.
//   bun run micro:importance [-- research/strategic-controller/results/policy-1K-recurrent.json]
import { readFileSync, writeFileSync } from 'node:fs'
import { benchmark, column } from '../src/client/runtime/micro/strategy/bench.js'
import { levelRef } from '../src/client/runtime/micro/strategy/learn.js'
import { netPolicy } from '../src/client/runtime/micro/strategy/net-policy.js'
import { FEATURE_NAMES } from '../src/client/runtime/micro/strategy/schema.js'

const file = process.argv[2] ?? 'research/strategic-controller/results/policy-1K-recurrent.json'
const pack = JSON.parse(readFileSync(file, 'utf8'))
const w = Float64Array.from(pack.weights)
const LEVELS = [3, 4, 5, 6, 7]
const N = 40

const relative = (make) => {
  const res = benchmark({ p: make }, { levels: LEVELS, split: 'val', n: N, base: 900 })
  return LEVELS.reduce((s, l) => s + column(res, l, 'p').mean / levelRef(l), 0) / LEVELS.length
}
const ablate = (idx) => () => {
  const inner = netPolicy(w, pack.shape)
  return (obs, legal, first) => {
    const x = Float64Array.from(obs)
    for (const i of idx) x[i] = 0
    return inner(x, legal, first)
  }
}

const base = relative(() => netPolicy(w, pack.shape))
const rows = FEATURE_NAMES.map((name, i) => ({ name, drop: base - relative(ablate([i])) }))
// The per-slot features, by kind (summed over the three slots): which kinds of information matter.
const kinds = [...new Set(FEATURE_NAMES.filter((n) => /\d$/.test(n)).map((n) => n.replace(/\d$/, '')))]
const groups = kinds.map((k) => ({
  name: `${k} (all slots)`,
  drop:
    base -
    relative(
      ablate(
        FEATURE_NAMES.flatMap((n, i) =>
          n.startsWith(k) && /\d$/.test(n) && n.slice(k.length).match(/^\d$/) ? [i] : [],
        ),
      ),
    ),
}))
rows.sort((a, b) => b.drop - a.drop)
groups.sort((a, b) => b.drop - a.drop)
const f = (x) => (x * 100).toFixed(1)
const md = [
  `# Feature importance of the trained 1K controller`,
  ``,
  `Score on validation scenarios (levels ${LEVELS.join(', ')}, ${N} each), as a share of the default heuristic's score: ${f(base)}% with every input; each row sets one input to 0 and shows the points lost. Negative: removing it helped (it is noise to this policy).`,
  ``,
  `## One input at a time`,
  `| input | points lost |`,
  `|---|---|`,
  ...rows.map((r) => `| ${r.name} | ${f(r.drop)} |`),
  ``,
  `## A kind of per-objective input, all three slots together`,
  `| inputs | points lost |`,
  `|---|---|`,
  ...groups.map((r) => `| ${r.name} | ${f(r.drop)} |`),
].join('\n')
const out = file.replace(/policy-.*\.json$/, 'feature-importance.md')
writeFileSync(out, `${md}\n`)
console.log(md)
console.log(`\nwritten to ${out}`)
