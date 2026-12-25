// The mechanism lab: bun run micro:mechanism -- --runs 12 --seed 2024 [--generations 60]
// One small network operates Zod's real queue and notification code in simulation, trained by play alone (no labels). Reports the score against today's behaviour
// and a hand-written rule, then looks for emergent behaviour: something the network does, the rules never do, and whose removal costs score.
import { writeFileSync } from 'node:fs'
import {
  MECH_ACTIONS,
  mechanismPolicy,
  mechanismWorld,
  rulePolicy,
  todayPolicy,
} from '../src/client/runtime/micro/mechanism.js'
import { subSeed } from '../src/client/runtime/micro/rng.js'
import { evaluateAsync, trainAsync } from '../src/client/runtime/micro/train.js'

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : d
}
const seed = Number(arg('seed', 2024))
const budget = {
  generations: Number(arg('generations', 60)),
  pop: Number(arg('pop', 48)),
  episodes: Number(arg('episodes', 8)),
  sigma: 0.15,
  rate: 6,
}
const VAL = subSeed(seed, 1_000_001)
const TEST = subSeed(seed, 2_000_003)

if (arg('worker') !== undefined) {
  // one independent training run, printed as one line of JSON
  const i = Number(arg('worker'))
  const { weights } = await trainAsync({ world: mechanismWorld, seed: subSeed(seed, i), ...budget })
  const val = (await evaluateAsync(mechanismWorld, mechanismWorld.policy(weights), VAL, 30)).score
  console.log(JSON.stringify({ i, val, weights: Array.from(weights) }))
  process.exit(0)
}

const runs = Number(arg('runs', 12))
const t0 = performance.now()
const procs = Array.from({ length: runs }, (_, i) =>
  Bun.spawn(
    [
      process.execPath,
      import.meta.path,
      '--worker',
      String(i),
      '--seed',
      String(seed),
      '--generations',
      String(budget.generations),
      '--pop',
      String(budget.pop),
      '--episodes',
      String(budget.episodes),
    ],
    { stdout: 'pipe', stderr: 'inherit' },
  ),
)
const trained = []
for (const p of procs) trained.push(JSON.parse((await new Response(p.stdout).text()).trim().split('\n').at(-1)))
const pick = trained.reduce((a, b) => (b.val > a.val ? b : a))
const W = Float64Array.from(pick.weights)
const shape = mechanismWorld.shape
const N = Number(arg('episodes-test', 150))
const n1 = (x, d = 1) => Number(x).toFixed(d)

const policies = {
  noop: () => 0,
  'today (drain when free)': todayPolicy,
  'hand-written rules': rulePolicy,
  'ONE network': mechanismPolicy(shape, W),
}
const res = {}
for (const [k, p] of Object.entries(policies)) res[k] = await evaluateAsync(mechanismWorld, p, TEST, N)

console.log(
  `\nmechanism world: ${runs} independent runs of one ${W.length}-weight network, ${MECH_ACTIONS.length} operations, no labels, seed ${seed}  (${n1((performance.now() - t0) / 1000, 0)}s)`,
)
console.log(
  `runs on validation (cost, lower is better): ${trained
    .map((t) => n1(-t.val, 0))
    .sort((a, b) => a - b)
    .join('  ')}\n`,
)
console.log(
  ' policy                       cost   left waiting  interruptions  stopped stuck / healthy  approvals unseen  mechanism intact',
)
for (const [k, m] of Object.entries(res)) {
  console.log(
    ` ${k.padEnd(27)} ${n1(m.cost, 0).padStart(5)}  ${n1(m.left).padStart(12)}  ${n1(m.interruptions).padStart(13)}  ${(`${n1(m.stopStuck)} / ${n1(m.stopHealthy)}`).padStart(22)}  ${n1(m.approvalsMissed, 2).padStart(16)}  ${n1(m.mechanismIntact * 100, 0).padStart(14)}%`,
  )
}

// where each policy's cost comes from, and which operation it actually uses
console.log('\nwhere the cost comes from (per episode):')
console.log(
  ' policy                       waiting   bell clutter   hung runs   unseen approvals   interruptions   actions',
)
for (const [k, m] of Object.entries(res))
  console.log(
    ` ${k.padEnd(27)} ${n1(m.k_delay, 0).padStart(7)}  ${n1(m.k_clutter, 0).padStart(13)}  ${n1(m.k_hung, 0).padStart(10)}  ${n1(m.k_stall, 0).padStart(17)}  ${n1(m.k_interrupt, 0).padStart(14)}  ${n1(m.k_actions, 0).padStart(8)}`,
  )
console.log('\noperations used per episode (a 20-minute hour is 120 ticks):')
for (const [k, m] of Object.entries(res))
  console.log(
    ` ${k.padEnd(27)} ${MECH_ACTIONS.map((a, i) => ({ a, v: m[`act${i}`] || 0 }))
      .filter((x) => x.v >= 0.05)
      .map((x) => `${x.a} ${n1(x.v)}`)
      .join('  ')}`,
  )

// what the network does that the rules never do
const L = res['ONE network']
const R = res['hand-written rules']
const T = res['today (drain when free)']
console.log('\nwhat each policy does, per 20-minute episode:')
console.log(' behaviour                                   today   rules   ONE network')
const row = (label, key) =>
  console.log(
    ` ${label.padEnd(42)} ${n1(T[key], 2).padStart(6)}  ${n1(R[key], 2).padStart(6)}  ${n1(L[key], 2).padStart(10)}`,
  )
row('mutes notifications', 'mutes')
row('unmutes', 'unmutes')
row('stops a hung run', 'stopStuck')
row('stops a healthy run', 'stopHealthy')
row('  ... to get an urgent message through', 'stopHealthyUrgent')
row('drops a duplicate message', 'dropDup')
row('drops an urgent message (a mistake)', 'dropUrgent')
row('drops another message', 'dropOther')
row('dismisses an old note', 'dismissStale')
row('dismisses a fresh note', 'dismissFresh')
row('dismisses an unseen approval (a mistake)', 'dismissApproval')
const share = (a, b) => (b ? (100 * a) / b : 0)
console.log(
  `\nmuting by context: muted ${n1(share(L.mutedActive, L.activeTicks), 0)}% of the time the person is working, ${n1(share(L.mutedAway, L.awayTicks), 0)}% of the time they are away (muting only helps when someone is there to be interrupted)`,
)

// emergence by ablation: switch each behaviour group off and see what it was worth
const groups = {
  'mute / unmute': [10, 11],
  'stop a run': [8, 9],
  'drop a queued message': [3, 4],
  'dismiss / read all / clear': [5, 6, 7],
}
console.log(
  '\nwhat each behaviour is worth (the network, forbidden to use it, picks its next best move; no retraining):',
)
console.log(' behaviour                      cost without it   change   used by the rules?   verdict')
const used = {
  'mute / unmute': R.mutes + R.unmutes,
  'stop a run': R.stopStuck + R.stopHealthy,
  'drop a queued message': R.dropDup + R.dropUrgent + R.dropOther,
  'dismiss / read all / clear': R.dismissStale + R.dismissFresh,
}
for (const [g, ban] of Object.entries(groups)) {
  const m = await evaluateAsync(mechanismWorld, mechanismPolicy(shape, W, ban), TEST, N)
  const delta = m.cost - L.cost
  const worth = delta > 0.02 * L.cost
  const ruled = used[g] > 0.05
  console.log(
    ` ${g.padEnd(30)} ${n1(m.cost, 0).padStart(14)}  ${(`${delta >= 0 ? '+' : ''}${n1(delta, 0)}`).padStart(7)}   ${(ruled ? 'yes' : 'no').padStart(17)}   ${worth ? (ruled ? 'worth something; the rules had it too' : 'EMERGENT: new and worth something') : 'not worth anything here'}`,
  )
}

// robustness: noisier readings, and the mechanism must never break
console.log('\nnoisier readings (the network was trained at noise 0.15):')
let intact = 1
for (const noise of [0.15, 0.3, 0.45]) {
  const a = await evaluateAsync(mechanismWorld, todayPolicy, TEST, 100, { noise })
  const b = await evaluateAsync(mechanismWorld, rulePolicy, TEST, 100, { noise })
  const c = await evaluateAsync(mechanismWorld, mechanismPolicy(shape, W), TEST, 100, { noise })
  intact = Math.min(intact, c.mechanismIntact)
  console.log(` noise ${noise}: today ${n1(a.cost, 0)}   rules ${n1(b.cost, 0)}   ONE network ${n1(c.cost, 0)}`)
}
console.log(
  `\nmechanism intact in every episode: ${intact === 1 ? 'yes (no message lost, none sent to another chat)' : 'NO'}`,
)

if (arg('out')) writeFileSync(arg('out'), JSON.stringify({ seed, cost: L.cost, weights: Array.from(W) }))
