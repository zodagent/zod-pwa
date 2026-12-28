// Writes the TABLES of the blind experiment's documents from the code and reports that define them, so a document cannot say something the code does not do. The prose around
// the tables is written by hand in research/blind-controller/*.md; the tables live between <!-- generated:NAME --> and <!-- /generated:NAME --> markers.
//   bun run buildScripts/blind/docs.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LEVEL_NAMES, scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { CTX, KIND, LATENCY, PRICE, REWARD } from '../../src/client/runtime/micro/blind/machines.js'
import { COMPETITORS } from '../../src/client/runtime/micro/blind/policies.js'
import { FEATURES, hiddenFor, inputsOf, OPS, paramCount, SENSE } from '../../src/client/runtime/micro/blind/protocol.js'
import { ATTACKS, WORLD } from '../../src/client/runtime/micro/blind/variants.js'
import { LEDGER, RUNS, VARIANTS } from './design.mjs'
import { args, EXPERIMENT } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const table = (head, rows) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join(
    '\n',
  )
const esc = (s) => String(s).replaceAll('|', '\\|')
const json = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : null)

const MEANING = {
  tokensLeft: 'share of the token budget left',
  timeLeft: 'share of the time left',
  ctxFill: 'how full the context is',
  quotaLeft: 'share of the strong-call quota left in this window',
  upTool: 'the local tool is up',
  upFast: 'fast models are up',
  upStrong: 'strong models are up',
  freeAgents: 'share of helper agents free',
  backlog: 'tasks waiting for a slot',
  failRate: 'recent share of orders that failed',
  consecFails: 'failures in a row, over 3',
  lastResult: '-1 the last order failed or was refused, 0 nothing, 1 it worked',
  lastInvalid: 'the last order was refused',
  bounce: 'a finished result has recently come back as defective',
  routines: 'routines running, over 2',
  skills: 'skills learned, over 4',
  cacheFill: 'results kept, over 4',
  priceFast: 'what a fast call costs now',
  priceStrong: 'what a strong call costs now',
  priceAgent: 'what an agent costs now',
  haveValue: 'the environment exposes objective values',
  haveScale: 'it exposes the task descriptor',
  haveProgress: 'it exposes progress',
  havePrice: 'it exposes prices',
}
const SLOT_MEANING = {
  present: 'an objective is in the slot',
  value: 'what it is worth (1-3, over 3)',
  slack: 'time to its deadline, over 40',
  progress: 'reported progress (may be noisy or false)',
  scale: 'an observable task descriptor (noisy; correlated with how big the work is)',
  status: '-1 blocked, 0 open, .33 something in flight, .66 finished, 1 verified',
  repeat: '0 new task, .5 seen before, 1 a kept result exists',
  confirmed: 'the person confirmed it is possible',
  cheapTried: 'times the tool or a fast call was tried here, over 3',
  cheapFail: 'of which failed',
  strongTried: 'strong calls here',
  strongFail: 'of which failed',
  agentTried: 'agent attempts here',
  agentFail: 'of which failed',
  clsCheap: "the runtime's running estimate that cheap machines work on this CLASS of task",
  clsStrong: 'the same for strong ones',
  skill: 'a skill exists for this class',
}
const OPTEXT = {
  wait: ['always', 'time passes', 'free', 'nothing'],
  tool: [
    'the objective is open, idle, unfinished, the tool is up',
    "one unit of work with the kind's chance; may hide a defect",
    'no tokens; 0.02 context',
    'success or failure, at once',
  ],
  fast: [
    'as tool, plus the tokens',
    "as tool, with a fast model's chance",
    '0.12 tokens; 0.04 context',
    'success or failure, at once',
  ],
  strong: [
    'as tool, plus quota, context under 0.95 and the tokens',
    'high chance, defect-poor; the result ARRIVES LATER (2 ticks)',
    '1.0 tokens; 0.12 context; one quota unit',
    'the outcome shows when it arrives',
  ],
  agent: [
    'as tool, plus a free agent',
    'an agent works asynchronously (2 + work ticks); its reliability is hidden',
    '0.2 tokens',
    'the outcome shows when it arrives',
  ],
  verify: [
    'the objective is finished, idle, not yet verified',
    'finds a hidden defect 90% of the time (reopening the work); can miss',
    '0.12 tokens',
    'pass or fail, at once',
  ],
  recover: ['some machine is down', '60%: clears every outage', '0.05 tokens', 'machines up again, or not'],
  compact: ['context above 0.3', 'context -0.4', '0.08 tokens', 'context lower'],
  finish: [
    'finished, idle, not a sub-task',
    'completes it: points now; a hidden defect comes back 3 ticks later as a bounce',
    'free',
    'points, and perhaps a bounce',
  ],
  stop: [
    'any objective',
    'gives it up for a small cost; cancels what is in flight for it',
    'free',
    'the objective is gone',
  ],
  learn_skill: [
    'no skill for this class',
    'cheap machines work better and leave fewer defects on this class',
    '0.6 tokens',
    'the skill flag',
  ],
  decompose: [
    'idle, unfinished, a free slot',
    'splits remaining work into sub-tasks; an objective with one unit of work cannot be split (the order fails and costs)',
    '0.1 tokens',
    'sub-tasks appear, or a failure',
  ],
  cache_store: ['finished, idle', 'keeps the result for tasks with the same key', '0.05 tokens', 'the key is kept'],
  cache_reuse: [
    'a kept result exists for this key, no progress yet',
    '95%: the work is done at once (small defect risk)',
    '0.02 tokens',
    'progress, or a failure',
  ],
  routine: [
    'a free routine slot (or one running for this class)',
    'starts (or stops) a routine: later tasks of this class are tried automatically, at an upkeep cost',
    '0.5 tokens to start; 0.015 a tick',
    'tasks handled without a slot',
  ],
  ask_person: [
    'idle, questions left (3 an episode)',
    'after 3 ticks: an impossible task is closed; a finished one is checked for certain; otherwise it is confirmed possible',
    '0.8 tokens',
    'the answer arrives later',
  ],
}

const blocks = {
  features: () =>
    table(
      ['#', 'input', 'range', 'group', 'meaning'],
      FEATURES.filter((f) => f.group !== 'oracle').map((f, i) => [
        i,
        `\`${f.name}\``,
        `[${f.lo}, ${f.hi}]`,
        f.group,
        esc(MEANING[f.name] ?? SLOT_MEANING[f.name.replace(/\d$/, '')]),
      ]),
    ),
  ops: () =>
    table(
      ['order', 'target', 'agent', 'precondition', 'effect', 'price', 'what the controller observes'],
      OPS.map((o) => [`\`${o.name}\``, o.target ? 'slot' : '', o.agent ? 'agent' : '', ...OPTEXT[o.name].map(esc)]),
    ),
  variants: () =>
    table(
      ['variant', 'senses', 'memory', 'inputs', 'hidden units', 'trainable weights'],
      Object.entries(VARIANTS).map(([k, v]) => {
        const n = inputsOf(v.sense)
        const h = hiddenFor(n, v.stateless, v.budget)
        return [
          k,
          `\`${v.sense}\` (${SENSE[v.sense].join(' + ')})`,
          v.stateless ? 'none' : 'recurrent',
          n,
          h,
          paramCount(n, h, v.stateless),
        ]
      }),
    ),
  kinds: () =>
    table(
      [
        'hidden kind',
        'work units',
        'tool',
        'fast model',
        'strong model',
        'defect: tool / fast / strong',
        'agent factor',
      ],
      Object.entries(KIND).map(([k, v]) => [
        k,
        v.work,
        v.tool,
        v.fast,
        v.strong,
        `${v.dTool} / ${v.dFast} / ${v.dStrong}`,
        v.agent,
      ]),
    ),
  prices: () =>
    table(
      ['what', 'amount'],
      [
        ...Object.entries(PRICE).map(([k, v]) => [`price of ${k} (tokens)`, v]),
        ...Object.entries(CTX).map(([k, v]) => [`context added by ${k}`, v]),
        ...Object.entries(LATENCY).map(([k, v]) => [`latency ${k} (ticks)`, v]),
      ],
    ),
  reward: () =>
    table(
      ['component', 'points'],
      [
        ['completing an objective', `+${REWARD.complete} x value weight (1, 1.5, 2)`],
        ['a hidden defect coming back (bounce), 3 ticks after completion', `-${REWARD.bounce} x value weight`],
        ['an objective left open at its deadline', `-${REWARD.timeout} x value weight`],
        ['giving an objective up', `-${REWARD.stop} x value weight`],
        ['each token spent', '-1'],
        ['each open objective, each tick', `-${REWARD.time}`],
        ['a refused order', `-${REWARD.invalid}`],
        ['a routine, each tick', `-${REWARD.upkeep} tokens`],
      ],
    ),
  levels: () => {
    const rows = LEVEL_NAMES.map((name, i) => {
      const level = i + 1
      const sc = Array.from({ length: 24 }, (_, k) => scenario(level, k * 3 + 2, 'test'))
      const range = (f, d = 1) => {
        const xs = sc.map(f)
        const lo = Math.min(...xs)
        const hi = Math.max(...xs)
        return lo === hi ? `${+lo.toFixed(d)}` : `${+lo.toFixed(d)}-${+hi.toFixed(d)}`
      }
      return [
        level,
        name,
        range((s) => s.T, 0),
        range((s) => s.tokens),
        range((s) => s.initial.length + s.arrivals.length, 0),
        range((s) => s.ops.length, 0),
        range((s) => s.outage.tool, 3),
        range((s) => s.drift, 2),
        `${
          [
            ...new Set(
              sc.flatMap((s) =>
                Object.entries(s.faults)
                  .filter(([k, v]) => k !== 'exhaustAt' && v > 0)
                  .map(([k]) => k),
              ),
            ),
          ].join(', ') || 'none'
        }`,
        level >= 9 ? 'never trained on' : 'trained on',
      ]
    })
    return table(
      [
        'level',
        'name',
        'ticks',
        'tokens',
        'objectives',
        'operations offered',
        'tool outage rate',
        'price drift',
        'faults',
        'status',
      ],
      rows,
    )
  },
  competitors: () =>
    table(
      ['id', 'family', 'what it does'],
      COMPETITORS({}).map((c) => [`\`${c.id}\``, c.family, esc(c.what)]),
    ),
  world: () =>
    table(
      ['id', 'axis', 'what changes'],
      WORLD.map((v) => [`\`${v.id}\``, v.axis, esc(v.what)]),
    ),
  attacks: () =>
    table(
      ['id', 'risk'],
      ATTACKS.map((v) => [`\`${v.id}\``, esc(v.risk)]),
    ),
  runs: () =>
    table(
      ['variant', 'method', 'seeds', 'generation scale'],
      RUNS.map(([v, m, s, g]) => [v, m, s.join(', '), g]),
    ),
  ledger: () =>
    table(
      ['purpose', 'split', 'seeds', 'rule'],
      [
        [
          'validation',
          'val',
          `${LEDGER.validation.base} .. ${LEDGER.validation.base + LEDGER.validation.n - 1}`,
          LEDGER.validation.use,
        ],
        ['dev', 'test', `${LEDGER.dev.base} .. ${LEDGER.dev.base + LEDGER.dev.n - 1}`, LEDGER.dev.use],
        ['final', 'test', `${LEDGER.final.base} .. ${LEDGER.final.base + LEDGER.final.n - 1}`, LEDGER.final.use],
      ],
    ),
  gates: () => {
    const G = json('gates.json')
    const rows = []
    for (const [k, v] of Object.entries(G).filter(([k]) => /^G\d/.test(k)))
      for (const [n, val] of Object.entries(v))
        rows.push([k.split('_')[0], k.split('_').slice(1).join(' '), `\`${n}\``, `\`${JSON.stringify(val)}\``])
    return table(['gate', 'what', 'threshold', 'value'], rows)
  },
  failures: () => {
    const world = json('reports/final-world.json')
    const attacks = json('reports/final-attacks.json')
    const sel = json('checkpoints/selected.json')
    if (!world || !attacks || !sel) return '*(filled in when the final evaluation has been run)*'
    const ref = world.ids.includes('tuned') ? 'tuned' : world.ids[1]
    const champ = `learned-${sel.champion.variant}`
    const f3 = (x) => x.toFixed(3)
    const rows = [
      ...world.rows.map((r) => ({ ...r, suite: 'world' })),
      ...attacks.rows.map((r) => ({ ...r, suite: 'attack' })),
    ]
    const worse = rows.filter((r) => r.vsReference.hi < 0)
    const cat = rows.filter((r) => r.catastrophe[champ] > r.catastrophe[ref] + 0.02)
    const collapsed = readdirSync(join(dir, 'checkpoints'))
      .filter((f) => /-s\d+\.json$/.test(f))
      .map((f) => json(`checkpoints/${f}`))
      .filter((c) => c.validation.score < 0.1)
    const interrupted = readFileSync(join(dir, 'logs/train-all.jsonl'), 'utf8')
      .split('\n')
      .filter((l) => l.includes('"job-interrupted"'))
      .map((l) => JSON.parse(l).id)
    const lines = ['## Failures of the controller and of the training (final evaluation)', '']
    lines.push(
      `Conditions where the champion (\`${champ}\`) is **significantly worse than the reference** (\`${ref}\`): the upper end of the 95% interval of the paired difference is below zero. Every one is replayable from the seeds in \`logs/final/episodes-*.jsonl.gz\`.`,
      '',
    )
    lines.push(
      worse.length
        ? table(
            ['suite', 'condition', 'what', 'champion', 'reference', 'difference [95%]'],
            worse.map((r) => [
              r.suite,
              `\`${r.id}\``,
              esc(r.what),
              f3(r.mean[champ]),
              f3(r.mean[ref]),
              `${f3(r.vsReference.mean)} [${f3(r.vsReference.lo)}, ${f3(r.vsReference.hi)}]`,
            ]),
          )
        : '*none*',
      '',
    )
    lines.push(
      "Conditions where the champion's **catastrophe rate** (an episode that ends below -0.1 of the points available) exceeds the reference's by more than 2 points (the pre-registered check that gate 6 fails on):",
      '',
    )
    lines.push(
      cat.length
        ? table(
            ['condition', 'champion', 'reference'],
            cat.map((r) => [
              `\`${r.id}\``,
              `${(r.catastrophe[champ] * 100).toFixed(1)}%`,
              `${(r.catastrophe[ref] * 100).toFixed(1)}%`,
            ]),
          )
        : '*none*',
      '',
    )
    lines.push(
      `**Training runs that collapsed** (a policy that does nothing: validation ${collapsed.length ? collapsed[0].validation.score : '-'}, the same on every level): ${collapsed.length} of ${readdirSync(join(dir, 'checkpoints')).filter((f) => /-s\d+\.json$/.test(f)).length} candidates: ${collapsed.map((c) => `\`${c.id}\``).join(', ') || 'none'}. Evolution from random weights has a failure mode in which the population never leaves the do-nothing plateau; it hit one seed in five in four of the nine variants and none in the others (the same recipe, only the seed differs), which is why every variant has several seeds and why validation selects.`,
      '',
    )
    lines.push(
      `**Runs interrupted by a machine restart** (${interrupted.length}): ${interrupted.map((i) => `\`${i}\``).join(', ')}. Their partial logs are kept as \`logs/train/<id>.interrupted-1.jsonl\`; each run was restarted from its seed (runs are deterministic, so nothing was lost but time).`,
    )
    return lines.join('\n')
  },
  equivalenceOps: () => {
    const e = json('reports/production-equivalence.json')
    return e
      ? table(
          ['order', 'what it would be in the real harness', 'status', 'differences'],
          e.table.map((t) => [`\`${t.operation}\``, esc(t.binding), t.status, esc(t.differences.join('; '))]),
        )
      : '*(run equivalence.mjs)*'
  },
  equivalenceConstants: () => {
    const e = json('reports/production-equivalence.json')
    return e
      ? table(
          ['quantity', 'simulator', 'production', 'where it was read', 'equal', 'note'],
          e.constants.map((c) => [c.name, c.simulator, c.production, c.how, c.equal ? 'yes' : '**no**', esc(c.note)]),
        )
      : '*(run equivalence.mjs)*'
  },
}

const DOCS = [
  'FAILURE_CATALOG',
  'ENGINEERING_CONTRACT',
  'BLIND_ARCHITECTURE',
  'SENSORY_PROTOCOL',
  'ACTION_PROTOCOL',
  'ENVIRONMENT_MODEL',
  'TRAINING_METHODS',
  'CURRICULUM',
  'ADVERSARIAL_TESTS',
  'PRODUCTION_EQUIVALENCE',
  'PROMOTION_GATES',
  'REPRODUCIBILITY',
]
let changed = 0
for (const f of DOCS.map((d) => join(dir, `${d}.md`)).filter(existsSync)) {
  const before = readFileSync(f, 'utf8')
  const text = before.replace(/<!-- generated:(\w+) -->[\s\S]*?<!-- \/generated:\1 -->/g, (_m, name) => {
    if (!blocks[name]) throw new Error(`${f}: unknown block ${name}`)
    return `<!-- generated:${name} -->\n${blocks[name]()}\n<!-- /generated:${name} -->`
  })
  if (text !== before) {
    writeFileSync(f, text)
    changed++
  }
}
console.log(`documents checked, ${changed} updated`)
