// Baselines on the real-harness game (src/client/runtime/micro/real/harness-game.js): the same games, played by the rules alone, by the shipped System 3 network, by a random player, by
// "always consult the chat model" and by a hand-written expert reflex. No model is called and no credit is spent.
//   bun run buildScripts/real-game-baselines.mjs [--n 200] [--base 1000] [--only rules] [--json out.json]
import { writeFileSync } from 'node:fs'
import { playGame } from '../src/client/runtime/micro/real/harness-game.js'
import { rng } from '../src/client/runtime/micro/rng.js'
import { createRunner, decodeWeights, STEP_ACTIONS } from '../src/client/runtime/micro/unified-infer.js'
import { UNIFIED_PACK } from '../src/client/runtime/micro/unified-pack.js'

const argv = process.argv.slice(2)
const flag = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d)
const n = Number(flag('n', 200))
const base = Number(flag('base', 1000))
const only = flag('only', null)
const A = Object.fromEntries(STEP_ACTIONS.map((a, i) => [a, i]))

/** The hand-written expert reflex: it reads only what the harness shows (the last result, System 1's own confidence), never the hidden facts. */
const expert = (_f, ctx) => {
  const { run, d, first } = ctx
  const last = run.last
  if (d.op !== 'call') return A.continue
  if (last && !last.ok && /no such file|not found|denied/i.test(last.text)) return A.finish // a failure that will not pass: report it
  if ((first?.pTop ?? 1) < 0.6) return A.defer // System 1 is not sure: ask the chat model for this step
  return A.continue
}
const shipped = createRunner(decodeWeights(UNIFIED_PACK))
const players = {
  rules: () => null,
  shipped: (f, ctx) => shipped.step(f, ctx),
  random: (() => {
    const r = rng(7)
    return () => r.int(STEP_ACTIONS.length)
  })(),
  'always-consult': () => A.defer,
  expert,
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const sd = (xs) => Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1))
const out = {}
for (const [name, make] of Object.entries(players)) {
  if (only && only !== name) continue
  const rows = []
  for (let i = 0; i < n; i++) rows.push(await playGame(base + i, name === 'rules' ? null : make))
  out[name] = rows
  const outcomes = {}
  for (const r of rows) outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1
  const sc = rows.map((r) => r.score)
  console.log(
    `${name.padEnd(15)} score ${mean(sc).toFixed(3)} ± ${((1.96 * sd(sc)) / Math.sqrt(n)).toFixed(3)}  done ${outcomes.done ?? 0} honest ${outcomes.honest ?? 0} wrong ${outcomes.wrong ?? 0} none ${outcomes.none ?? 0}  chat ${mean(rows.map((r) => r.world.sys2)).toFixed(2)} dec ${mean(rows.map((r) => r.world.sys1)).toFixed(2)} tools ${mean(rows.map((r) => r.world.calls)).toFixed(2)} waits ${mean(rows.map((r) => r.world.waits)).toFixed(2)}`,
  )
}
if (flag('json', null)) writeFileSync(flag('json', ''), JSON.stringify(out))
process.exit(0)
