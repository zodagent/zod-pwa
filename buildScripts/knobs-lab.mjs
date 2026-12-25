// The magic-number lab: bun run micro:knobs -- --runs 8 --seed 1 --hidden 16 [--generations 120] [--out knobs.json]
// One tiny network sets the harness's fixed numbers; compared with today's constants and with the best constants one could tune by hand.
import { writeFileSync } from 'node:fs'
import { knobStudy } from '../src/client/runtime/micro/knobs-study.js'

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : d
}
const t0 = performance.now()
const r = knobStudy({
  runs: Number(arg('runs', 6)),
  seed: Number(arg('seed', 1)),
  hidden: Number(arg('hidden', 16)),
  generations: Number(arg('generations', 120)),
})
const n = (x, d = 0) => Number(x).toFixed(d)
const total = (m) => -m.score
const pct = (a, b) => `${a <= b ? '-' : '+'}${n((Math.abs(a - b) / b) * 100)}%`
console.log(
  `\nnetwork: ${r.parameters} weights (hidden ${r.hidden}), ${r.runs} independent runs, seed ${r.seed}, picked run ${r.picked}   (${n((performance.now() - t0) / 1000)}s)`,
)
console.log(`best constants tuned by hand-search on the training world: ${JSON.stringify(r.tuned)}\n`)
console.log(
  ' world                          today   tuned constants   re-tuned for this world   learned network   learned vs today   vs tuned   vs re-tuned',
)
for (const w of r.worlds) {
  const [a, b, c, d] = [w.today, w.tuned, w.retuned, w.learned].map(total)
  console.log(
    ` ${w.label.padEnd(30)} ${n(a).padStart(6)}   ${n(b).padStart(14)}   ${n(c).padStart(22)}   ${n(d).padStart(15)}   ${pct(d, a).padStart(16)}   ${pct(d, b).padStart(8)}   ${pct(d, c).padStart(10)}`,
  )
}
const w0 = r.worlds[0]
console.log('\ncost by decision, world as trained (lower is better):')
console.log(' decision    today   tuned   learned')
for (const k of ['stop', 'wait', 'timeout', 'keep', 'read', 'agents'])
  console.log(
    ` ${k.padEnd(9)} ${n(w0.today[k]).padStart(6)}  ${n(w0.tuned[k]).padStart(6)}  ${n(w0.learned[k]).padStart(8)}`,
  )
const out = arg('out')
if (out) {
  writeFileSync(out, `${JSON.stringify(r)}\n`)
  console.log(`\nsaved to ${out}`)
}
