// Where does the network lose to today's rules on the queue and bell? bun research/ulp-baseline-2/mechanism-breakdown.mjs [episodes] [network.json]
// Runs today's rule, the hand-written rules and the frozen network over the same seeds the lab judged on (the queue and bell are Zod's real queue.js and notifications.js), and lists every
// cost component and every kind of move, ordered by how much the network differs from today.
import { readFileSync } from 'node:fs'
import { MECH_ACTIONS, rulePolicy, runMechanism, todayPolicy } from '../../src/client/runtime/micro/mechanism.js'
import { subSeed } from '../../src/client/runtime/micro/rng.js'
import { testSeed } from '../../src/client/runtime/micro/train.js'
import { unifiedPolicy } from '../../src/client/runtime/micro/unified.js'

const saved = JSON.parse(readFileSync(process.argv[3] ? process.argv[3] : new URL('./network.json', import.meta.url), 'utf8'))
const N = Number(process.argv[2] || 100)
const TEST = subSeed(saved.seed, 2_000_003)
const one = unifiedPolicy({ inputs: 29, hidden: 24, outputs: 28 }, Float64Array.from(saved.weights)).mechanism
const policies = { today: todayPolicy, rules: rulePolicy, network: one }

const mean = {}
for (const [name, decide] of Object.entries(policies)) {
  const sum = {}
  for (let i = 0; i < N; i++) {
    const r = await runMechanism(testSeed(TEST, i), decide)
    for (const [k, v] of Object.entries(r)) if (typeof v === 'number') sum[k] = (sum[k] || 0) + v
  }
  mean[name] = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / N]))
}
const keys = Object.keys(mean.today).filter((k) => !['score', 'mechanismIntact'].includes(k))
keys.sort((a, b) => Math.abs(mean.network[b] - mean.today[b]) - Math.abs(mean.network[a] - mean.today[a]))
const f = (x) => x.toFixed(2).padStart(8)
console.log(`${N} episodes, the lab's test seeds. cost = ${f(mean.today.cost)} today, ${f(mean.rules.cost)} rules, ${f(mean.network.cost)} network\n`)
console.log(` ${'component or move'.padEnd(22)}${'today'.padStart(8)}${'rules'.padStart(8)}${'network'.padStart(9)}${'network - today'.padStart(17)}`)
for (const k of keys.slice(0, 22)) console.log(` ${k.padEnd(22)}${f(mean.today[k])}${f(mean.rules[k])}${f(mean.network[k])}${f(mean.network[k] - mean.today[k]).padStart(17)}`)
console.log(`\n(${MECH_ACTIONS.length} possible moves; the network used only the ones that show a count above)`)
