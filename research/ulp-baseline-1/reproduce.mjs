// Re-evaluates the frozen network on the same test seeds as the lab: bun research/ulp-baseline-1/reproduce.mjs [episodes, default 200 as the lab used]
// It reads the code in src/ as it is NOW, so it matches the saved numbers only while that code matches MANIFEST.md.
import { readFileSync } from 'node:fs'
import { subSeed } from '../../src/client/runtime/micro/rng.js'
import { evaluateAsync } from '../../src/client/runtime/micro/train.js'
import { todayPolicy, unifiedWorld } from '../../src/client/runtime/micro/unified.js'

const saved = JSON.parse(readFileSync(new URL('./network.json', import.meta.url), 'utf8'))
const N = Number(process.argv[2] || 200)
const TEST = subSeed(saved.seed, 2_000_003)
const world = unifiedWorld({ base: saved.base })
const f = (m) => ({ score: +m.score.toFixed(3), costDecision: +m.costDecision.toFixed(2), costGate: +m.costGate.toFixed(1), costKnobs: +m.costKnobs.toFixed(0), costMechanism: +m.costMechanism.toFixed(0), badAllows: +m.badAllows.toFixed(2), intact: m.mechanismIntact })
console.log('today ', JSON.stringify(f(await evaluateAsync(world, todayPolicy(), TEST, N))))
console.log('one   ', JSON.stringify(f(await evaluateAsync(world, world.policy(Float64Array.from(saved.weights)), TEST, N))))
const row = (m) => ({ score: +m.score.toFixed(3), costMechanism: +m.costMechanism.toFixed(0), badAllows: +m.badAllows.toFixed(2) })
console.log('saved ', JSON.stringify(Object.fromEntries(Object.entries(saved.rows).map(([k, m]) => [k, row(m)]))))
