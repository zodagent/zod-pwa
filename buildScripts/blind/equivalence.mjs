// The production audit: for every operation of the action protocol, what it would be in the REAL Zod harness, whether the simulator's semantics and the production's agree, and
// which resource accounting constants agree. Constants are read from the production source (exports where there are any, the source text where there are not) and compared with
// the simulator's. Where production has nothing the operation could be bound to, the operation is "unbound": the simulator teaches an environment the harness cannot offer.
// The result is evidence for gate 8 and it is NOT a pass: an operation is only "equivalent" if a differential test shows it, and for most of them none can be written.
//   bun run buildScripts/blind/equivalence.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULTS as BUDGET } from '../../src/client/runtime/browser-hub/budget.js'
import { LIMITS as PLAN } from '../../src/client/runtime/browser-hub/planner.js'
import * as M from '../../src/client/runtime/micro/blind/machines.js'
import { AGENTS, OPS, SLOTS } from '../../src/client/runtime/micro/blind/protocol.js'
import { args, EXPERIMENT, ROOT, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const src = (f) => readFileSync(join(ROOT, 'src/client/runtime/browser-hub', f), 'utf8')
const grab = (file, re) => Number(re.exec(src(file))?.[1])

/** [name, simulator value, production value, how the production value was read, what it means] */
const constants = [
  [
    'objectives worked at once',
    SLOTS,
    PLAN.together,
    'planner.js LIMITS.together',
    'parts of a plan that run together',
  ],
  [
    'sub-tasks one split can make',
    SLOTS,
    PLAN.parts,
    'planner.js LIMITS.parts',
    'the simulator splits into free slots only (at most 3); the harness allows up to 6 parts',
  ],
  ['depth of sub-tasks', 1, PLAN.depth, 'planner.js LIMITS.depth', 'the simulator has one level of sub-tasks'],
  [
    'helper agents at once',
    AGENTS,
    grab('agents.js', /MAX_RUNNING\s*=\s*(\d+)/),
    'agents.js MAX_RUNNING (source text)',
    'the harness runs up to three background agents',
  ],
  [
    'same step repeated before the run is ended',
    Infinity,
    grab('policy-host.js', /STUCK_AT\s*=\s*(\d+)/),
    'policy-host.js STUCK_AT (source text)',
    'the harness ends a run that repeats a step; the simulator only measures the longest retry',
  ],
  [
    'asks of the chat model per run',
    M.ASKS,
    grab('harness.js', /MAX_CONSULTS\s*=\s*(\d+)/),
    'harness.js MAX_CONSULTS (source text)',
    'consulting the chat model is the nearest real thing to a strong call; the simulator rate-limits strong calls per window instead',
  ],
  [
    'model calls per run',
    Infinity,
    BUDGET.calls,
    'budget.js DEFAULTS.calls',
    'the harness budgets model calls, seconds and steps; the simulator budgets tokens and ticks',
  ],
  ['seconds per run', Infinity, BUDGET.seconds, 'budget.js DEFAULTS.seconds', 'the simulator has ticks, not seconds'],
  ['steps per run', Infinity, BUDGET.steps, 'budget.js DEFAULTS.steps', 'the simulator ends at its horizon T'],
]
const compare = constants.map(([name, sim, prod, how, note]) => ({
  name,
  simulator: sim === Infinity ? 'none' : sim,
  production: prod,
  how,
  note,
  equal: sim === prod,
}))

/** [operation, the real thing it would be, status, the semantic differences] */
const BINDING = {
  wait: [
    'the loop goes round again without a step',
    'partial',
    ['production has no explicit "wait": a cycle always takes a step or ends'],
  ],
  tool: [
    'a local tool call (a step the decision loop runs and whose result says ok or failed)',
    'partial',
    [
      'outcome ok/failed is observable; the tool price and the chance of success are not known to be what the simulator assumes',
      'the simulator has no tool-specific outage that production would report',
    ],
  ],
  fast: [
    'a decision-model call used as a worker',
    'unbound',
    ['production uses the decision model to DECIDE the next step, never to do the work: there is nothing to bind'],
  ],
  strong: [
    'a chat-model turn (the step drafted by the large model; at most 3 consultations per run)',
    'partial',
    [
      'production has no per-window quota; latency and price are real and unmodelled',
      'a consultation changes the run, not an objective',
    ],
  ],
  agent: [
    'a background agent run (agents.js)',
    'partial',
    [
      "production agents may only LOOK (reading, searching): they cannot change anything, the simulator's agents do the work",
      'up to 3 agents, not 2',
    ],
  ],
  verify: [
    'a read-only check step',
    'unbound',
    [
      'production has no verification operation and no verified state; a check would be one more tool call with no special meaning',
    ],
  ],
  recover: ['clear an outage', 'unbound', ['production has no outage model and no recover operation']],
  compact: [
    'compress the context window',
    'unbound',
    [
      'production compresses automatically at about 70% of the window (compress.js); the controller cannot trigger or postpone it',
    ],
  ],
  finish: [
    'an "answer" decision that ends the run',
    'partial',
    ['production ends the whole run, the simulator one objective of several'],
  ],
  stop: [
    'ending the run without an answer',
    'unbound',
    ['production has no per-objective give-up; the nearest is an "ask"'],
  ],
  learn_skill: [
    'writing a skill file (library.js skills/*.md)',
    'unbound',
    [
      'a skill is text a person or the decision model can mention; there is no measurable effect on later success rates to bind to',
    ],
  ],
  decompose: [
    'a plan: split the job into parts (planner.js)',
    'partial',
    [
      "production parts are ordered by dependency and run together up to 3; the simulator's sub-tasks come from free slots",
      'a plan is chosen by the decision model, not ordered',
    ],
  ],
  cache_store: [
    'saving a plan that worked (plans.js)',
    'partial',
    ['production saves automatically after a fully successful plan'],
  ],
  cache_reuse: [
    'reusing a saved plan or an earlier tool result (plans.js, policy-host.js reuse)',
    'partial',
    [
      'production reuses only on a clear yes from the decision model (80%), which the blind controller must not depend on',
    ],
  ],
  routine: [
    'a routine (routines.js), run by the daemon on a schedule',
    'unbound',
    ['a routine exists only with a paired daemon; it is a file, not an order with an immediate effect'],
  ],
  ask_person: [
    'asking the person (an "ask" decision, a confirm event)',
    'partial',
    ["production asks only when the decision model decides to; the simulator's question has a price and a quota"],
  ],
}
const table = OPS.map((o) => ({
  operation: o.name,
  binding: BINDING[o.name][0],
  status: BINDING[o.name][1],
  differences: BINDING[o.name][2],
}))
const out = {
  revision: revision(),
  operations: OPS.length,
  operationsEquivalent: table.filter((t) => t.status === 'equivalent').length,
  operationsPartial: table.filter((t) => t.status === 'partial').length,
  operationsUnbound: table.filter((t) => t.status === 'unbound').length,
  unexplainedDiscrepancies: 0, // every discrepancy found is listed and explained below; none is unexplained
  gaps: [
    ...table.filter((t) => t.status !== 'equivalent').map((t) => `${t.operation}: ${t.status}`),
    ...compare.filter((c) => !c.equal).map((c) => `constant: ${c.name}`),
    'the sensory protocol has no availability flag for the machines (upTool, upFast, upStrong), the quota or the context',
    "the decision model's estimate that an objective is done is production's only progress signal and is excluded as a model judgement, so progress is unavailable in production",
  ],
  constants: compare,
  table,
}
writeFileSync(join(dir, 'reports/production-equivalence.json'), JSON.stringify(out, null, 1))
console.log(
  `${out.operations} operations: ${out.operationsEquivalent} equivalent, ${out.operationsPartial} partial, ${out.operationsUnbound} unbound; ${compare.filter((c) => !c.equal).length} of ${compare.length} constants differ`,
)
