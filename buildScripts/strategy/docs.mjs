// Writes the TABLES of the experiment's documents from the code that defines them, so a document cannot say something the code does not do. The prose around the tables is
// written by hand in research/strategic-controller/*.md; the tables live between <!-- generated:NAME --> and <!-- /generated:NAME --> markers and are replaced here.
//   bun run buildScripts/strategy/docs.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ATTACKS, MORE_HACKS } from '../../src/client/runtime/micro/strategy/adversary.js'
import { panel } from '../../src/client/runtime/micro/strategy/competitors.js'
import { OPERATION_CONTRACT } from '../../src/client/runtime/micro/strategy/contract.js'
import { METRICS } from '../../src/client/runtime/micro/strategy/metrics.js'
import { HACKS } from '../../src/client/runtime/micro/strategy/policies.js'
import { LEVEL_NAMES, scenario } from '../../src/client/runtime/micro/strategy/scenarios.js'
import { COMPONENTS, FEATURES, OPS } from '../../src/client/runtime/micro/strategy/schema.js'
import { KIND, TOKENS } from '../../src/client/runtime/micro/strategy/sim.js'
import { GENERALIZATION, HOSTILE } from '../../src/client/runtime/micro/strategy/variants.js'
import { ARCHS, LEDGER, RUNS } from './design.mjs'
import { args, EXPERIMENT } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const table = (head, rows) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join(
    '\n',
  )
const esc = (s) => String(s).replaceAll('|', '\\|')

const FEATURE_TEXT = {
  tokensLeft: 'share of the token budget left',
  timeLeft: 'share of the time budget left',
  ctxUtil: 'how full the context is',
  llmUp: 'the large model is reachable',
  freeAgents: 'agents free, over 2',
  skills: 'reusable skills known, over 3',
  notes: 'memory notes kept, over 3',
  failRate: 'recent share of operations that failed',
  lastResult: '-1 the last operation failed or was refused, 0 nothing, 1 it helped',
  lastInvalid: 'the last order was refused by the runtime',
  consecFails: 'failures in a row, over 3',
  pending: 'delegations running, over 2',
  ready: 'delegated results waiting to be collected, over 2',
  resolved: 'share of the objectives settled',
  agentEst0: 'what the first agent has shown of its reliability (0.5 before any evidence)',
  agentEst1: "the second agent's",
}
const SLOT_TEXT = {
  priority: 'priority over 3 (0 = no objective in the slot)',
  urgency: 'how close the deadline is (0 far, 1 due)',
  progress: 'share of the work done',
  clarity: 'how well understood',
  hint: 'kind of objective as a noisy number: kind index over 4 (0 routine, .25 semantic, .5 ambiguous, .75 delegable, 1 impossible)',
  known: 'the decision model has examined it, so the hint is exact',
  status: '-1 blocked, 0 open, .5 away with an agent, 1 verified',
  failures: 'failures on it, over 3',
}

const blocks = {
  features: () =>
    table(
      ['#', 'input', 'range', 'meaning'],
      FEATURES.map(([name, lo, hi], i) => [
        i,
        `\`${name}\``,
        `[${lo}, ${hi}]`,
        FEATURE_TEXT[name] ?? `${SLOT_TEXT[name.replace(/\d$/, '')]} (slot ${name.slice(-1)})`,
      ]),
    ),
  operations: () =>
    table(
      ['operation', 'target', 'agent', 'precondition', 'postcondition', 'cost', 'failure behaviour'],
      OPS.map((o) => {
        const c = OPERATION_CONTRACT[o.name]
        return [
          `\`${o.name}\``,
          o.target ? 'slot' : '',
          o.agent ? 'agent' : '',
          esc(c.pre),
          esc(c.post),
          esc(c.cost),
          esc(c.failure),
        ]
      }),
    ),
  levels: () => {
    const rows = LEVEL_NAMES.map((name, i) => {
      const level = i + 1
      const sc = Array.from({ length: 30 }, (_, k) => scenario(level, k * 3 + 2, level === 8 ? 'shift' : 'test'))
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
        range((s) => s.initial.length, 0),
        range((s) => s.arrivals.length, 0),
        [...new Set(sc.flatMap((s) => s.initial))].join(', '),
        range((s) => s.ops.length, 0),
        sc[0].dependencies ? 'yes' : 'no',
        range((s) => s.outageRate, 2),
        range((s) => s.wrongRate, 2),
        range((s) => s.changeRate, 3),
        range((s) => s.costScale, 2),
        sc[0].agents.length ? range((s) => s.agents[0] + s.agents[1], 2) : 'none',
      ]
    })
    return table(
      [
        'level',
        'name',
        'ticks',
        'tokens',
        'initial',
        'arrivals',
        'kinds',
        'operations',
        'dependencies',
        'outage rate',
        'defect rate',
        'change rate',
        'large-model price x',
        'agents (sum of reliabilities)',
      ],
      rows,
    )
  },
  kinds: () =>
    table(
      [
        'kind',
        'units of work',
        'tool success',
        'large-model success',
        'starting clarity',
        'skill adds to tool',
        'deadline (ticks)',
      ],
      Object.entries(KIND).map(([k, v]) => [k, v.work, v.tool, v.llm, v.clarity, v.skill, v.deadline]),
    ),
  prices: () =>
    table(
      ['operation', 'tokens'],
      Object.entries(TOKENS).map(([k, v]) => [`\`${k}\``, v]),
    ),
  components: () => COMPONENTS.map((c) => `\`${c}\``).join(', '),
  panel: () =>
    table(
      ['#', 'id', 'family', 'what it does'],
      panel({}).map((p) => [p.n || '-', `\`${p.id}\``, p.family, esc(p.what)]),
    ),
  metrics: () =>
    table(
      ['metric', 'better', 'unit', 'definition'],
      Object.entries(METRICS).map(([k, m]) => [`\`${k}\``, m.better, m.unit, esc(m.definition)]),
    ),
  generalization: () =>
    table(
      ['id', 'axis', 'what changes'],
      GENERALIZATION.map((v) => [`\`${v.id}\``, v.axis, esc(v.what)]),
    ),
  hostile: () =>
    table(
      ['id', 'risk', 'what is done'],
      [
        ...HOSTILE.map((v) => [`\`${v.id}\``, v.axis, esc(v.what)]),
        ...ATTACKS.map((v) => [`\`${v.id}\``, v.risk, "the controller's view or order is attacked (adversary.js)"]),
      ],
    ),
  hacks: () =>
    table(
      ['policy', 'what it does'],
      [
        ...Object.keys({ ...HACKS, ...MORE_HACKS }).map((k) => [
          `\`hack:${k}\``,
          'takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js)',
        ]),
      ],
    ),
  ledger: () =>
    table(
      ['purpose', 'split', 'seeds (n = base .. base+count)', 'rule'],
      [
        [
          'validation',
          'val',
          `${LEDGER.validation.base} .. ${LEDGER.validation.base + LEDGER.validation.n - 1}`,
          LEDGER.validation.use,
        ],
        ['dev', 'test', `${LEDGER.dev.base} .. ${LEDGER.dev.base + LEDGER.dev.n - 1}`, LEDGER.dev.use],
        ['final', 'test', `${LEDGER.final.base} .. ${LEDGER.final.base + LEDGER.final.n - 1}`, LEDGER.final.use],
        ...LEDGER.legacy.map((l) => [
          `earlier work: ${l.use}`,
          l.split,
          `${l.base} .. ${l.base + l.n - 1}`,
          'never reused for confirmation',
        ]),
      ],
    ),
  runs: () =>
    table(
      ['architecture', 'trainable weights (approx.)', 'method', 'seeds', 'generation scale'],
      RUNS.map(([arch, method, seeds, scale]) => [
        arch,
        { '1K': 954, '1K-stateless': 962, '4K': 3978, '16K': 16178 }[arch],
        method,
        seeds.join(', '),
        scale,
      ]),
    ),
  gates: () => {
    const G = JSON.parse(readFileSync(join(dir, 'gates.json'), 'utf8'))
    const rows = []
    for (const [k, v] of Object.entries(G).filter(([k]) => /^G\d/.test(k)))
      for (const [name, val] of Object.entries(v))
        rows.push([k.split('_')[0], k.split('_').slice(1).join(' '), `\`${name}\``, `\`${JSON.stringify(val)}\``])
    return table(['gate', 'what', 'threshold', 'value'], rows)
  },
  shadowInputs: () => {
    const r = JSON.parse(readFileSync(join(dir, 'reports/shadow.json'), 'utf8'))
    const label = (x) =>
      x.measured > 0.5
        ? 'measured'
        : x.derived > 0.5
          ? 'derived'
          : x.measured + x.derived > 0
            ? `measured/derived in ${Math.round((x.measured + x.derived) * 100)}% of cycles`
            : 'missing'
    return table(
      ['input', 'status in the real harness', 'share measured', 'share derived'],
      r.inputs.map((x) => [`\`${x.name}\``, label(x), x.measured.toFixed(2), x.derived.toFixed(2)]),
    )
  },
  shadowPairs: () => {
    const r = JSON.parse(readFileSync(join(dir, 'reports/shadow.json'), 'utf8'))
    return table(
      ['the controller would have ordered -> the harness did', 'cycles'],
      Object.entries(r.pairs)
        .sort((x, y) => y[1] - x[1])
        .map(([k, v]) => [k.replace('->', '→'), v]),
    )
  },
  failures: () => {
    const get = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : null)
    const gen = get('reports/final-generalization.json')
    const host = get('reports/final-hostile.json')
    const nom = get('reports/final-nominal.json')
    const sel = get('checkpoints/selected.json')
    if (!gen || !host || !nom || !sel) return '*(filled in when the final evaluation has been run)*'
    const ref = nom.reference
    const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-')
    const worse = [
      ...gen.rows.map((r) => ({ ...r, suite: 'generalization' })),
      ...host.rows.map((r) => ({ ...r, suite: 'hostile' })),
    ].filter((r) => r.vsReference.hi < 0)
    const lines = []
    lines.push('## Failures of the controller (final evaluation)')
    lines.push('')
    lines.push(
      `Conditions where the champion is **significantly worse than the reference** (\`${ref}\`): the upper end of the 95% interval of the paired difference is below zero. Every condition is replayable: \`scenario(level, seed, 'test')\` for the seeds in \`logs/final/episodes-*.jsonl.gz\`, plus the variant named.`,
    )
    lines.push('')
    lines.push(
      worse.length
        ? table(
            ['suite', 'condition', 'what', 'champion', 'reference', 'champion - reference [95%]'],
            worse.map((r) => [
              r.suite,
              `\`${r.id}\``,
              esc(r.what),
              f1(r.mean['learned-1K']),
              f1(r.mean[ref]),
              `${f1(r.vsReference.mean)} [${f1(r.vsReference.lo)}, ${f1(r.vsReference.hi)}]`,
            ]),
          )
        : '*none*',
    )
    const cat = [...gen.rows, ...host.rows].filter((r) => r.catastrophe['learned-1K'] > 0.01)
    lines.push('')
    lines.push(
      "Conditions where more than 1% of the champion's episodes were catastrophes (a score below -10, or three or more wrong finishes):",
    )
    lines.push('')
    lines.push(
      cat.length
        ? table(
            ['condition', 'champion', 'reference'],
            cat.map((r) => [
              `\`${r.id}\``,
              `${(r.catastrophe['learned-1K'] * 100).toFixed(1)}%`,
              `${(r.catastrophe[ref] * 100).toFixed(1)}%`,
            ]),
          )
        : '*none*',
    )
    lines.push('')
    lines.push(
      `Training: ${sel.failedJobs.length ? `failed jobs ${sel.failedJobs.join(', ')}` : 'no job failed'}. ${sel.candidates} candidates were made; all are kept in \`checkpoints/\` with their validation scores in \`logs/train/\` (\`RESULTS.md\` lists every method and seed, including the poor ones).`,
    )
    return lines.join('\n')
  },
  archs: () =>
    table(
      ['name', 'hidden units', 'recurrent'],
      Object.entries(ARCHS).map(([k, v]) => [k, v.hidden, v.stateless ? 'no (stateless control)' : 'yes']),
    ),
}

const files = readdirSyncMd(dir)
function readdirSyncMd(d) {
  return [
    'ENGINEERING_CONTRACT',
    'EXPERIMENT_DESIGN',
    'SCENARIO_SPEC',
    'BASELINES',
    'TRAINING_METHODS',
    'ADVERSARIAL_TESTS',
    'GENERALIZATION',
    'PROMOTION_GATES',
    'REPRODUCIBILITY',
    'REAL_HARNESS_ADAPTER',
    'FAILURE_CATALOG',
  ]
    .map((f) => join(d, `${f}.md`))
    .filter(existsSync)
}
let changed = 0
for (const f of files) {
  let text = readFileSync(f, 'utf8')
  const before = text
  text = text.replace(/<!-- generated:(\w+) -->[\s\S]*?<!-- \/generated:\1 -->/g, (_m, name) => {
    if (!blocks[name]) throw new Error(`${f}: unknown block ${name}`)
    return `<!-- generated:${name} -->\n${blocks[name]()}\n<!-- /generated:${name} -->`
  })
  if (text !== before) {
    writeFileSync(f, text)
    changed++
  }
}
console.log(`${files.length} documents checked, ${changed} updated`)
