// The reuse world: a headless, seeded simulation of ONE TASK in which the agent keeps wanting to call a tool it has already called. Each task belongs to a FAMILY (a catalogue, a
// live status, a file that changes after a write, ...) that decides when an earlier result stops being right. The policy sees only what the harness can see BEFORE the chat model
// drafts the arguments (REUSE_SLOTS), never the family and never the truth. Every rate below is an assumption written down so it can be changed; nothing is measured from real runs.
//
// Costs are in seconds-equivalent units chosen by the author of this file, NOT by the person (ledger entry v3 in research/SCORING-LEDGER.md): the chat model drafting arguments is
// 20 (a real run showed 17 to 30), asking the decision model 1.5, running the tool its own time. Reusing a result that no longer fits the request costs 60 (a wrong answer or a
// redo, unmeasured). A wrong reuse is counted in two kinds and never hidden: STALE (same request, the thing changed) and WRONG REQUEST (the earlier result answered a different one).
import { ASK, kernel, REUSE, REUSE_SLOTS, RUN } from './reuse-infer.js'
import { rng } from './rng.js'

export const COSTS = { draft: 20, ask: 1.5, wrong: 60, dmAccuracy: 0.92 }
const clip = (x) => Math.max(0, Math.min(1, x))

/**
 * The families. vol: how an earlier result stops being right. never: it never does. time(period): after `period` steps (jittered). always: every step. write: a relevant write changes
 * it (pWrite: a write happens at a step, pRel: that it concerns this tool's thing). pSame: the chance the next wanted call has the same arguments as the last one. pool: how many
 * different requests exist (search has many). known: the chance the decision model already read the arguments. ms: the tool's own run time. safe/outside: what the harness knows of the tool.
 */
export const FAMILIES = {
  // split: [round 1, round 2]. null: not used in that round.
  catalogue: fam(['train', 'train', 'train', 'train'], {
    vol: 'never',
    pSame: 0.75,
    pool: 3,
    known: 0.4,
    ms: 1,
    safe: 1,
    outside: 0,
  }),
  status: fam(['train', 'train', 'train', 'train'], {
    vol: 'time',
    period: [1, 2],
    pSame: 0.95,
    pool: 2,
    known: 0.5,
    ms: 3,
    safe: 1,
    outside: 1,
  }),
  fileRead: fam(['train', 'train', 'train', 'train'], {
    vol: 'write',
    pWrite: 0.25,
    pRel: 0.8,
    pSame: 0.8,
    pool: 3,
    known: 0.5,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  search: fam(['train', 'train', 'train', 'train'], {
    vol: 'never',
    pSame: 0.15,
    pool: 40,
    known: 0.3,
    ms: 6,
    safe: 1,
    outside: 1,
  }),
  // validation: whole families the trainer never saw; used to pick the network and its margin
  memoryRecall: fam(['val', 'val', 'train', 'train'], {
    vol: 'write',
    pWrite: 0.15,
    pRel: 0.5,
    pSame: 0.85,
    pool: 2,
    known: 0.6,
    ms: 1,
    safe: 1,
    outside: 0,
  }),
  dirListing: fam(['val', 'val', 'train', 'train'], {
    vol: 'write',
    pWrite: 0.35,
    pRel: 0.35,
    pSame: 0.9,
    pool: 2,
    known: 0.4,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  // round 1 test (frozen, run once). In round 2 these have been seen, so they are validation.
  clock: fam(['test', 'val', 'train', 'train'], {
    vol: 'always',
    pSame: 0.95,
    pool: 1,
    known: 0.5,
    ms: 0.2,
    safe: 1,
    outside: 0,
  }),
  docFetch: fam(['test', 'val', 'train', 'train'], {
    vol: 'time',
    period: [8, 14],
    pSame: 0.6,
    pool: 4,
    known: 0.3,
    ms: 8,
    safe: 1,
    outside: 1,
  }),
  sendMessage: fam(['test', 'test', 'test', 'val'], {
    vol: 'never',
    pSame: 0.5,
    pool: 2,
    known: 0.5,
    ms: 2,
    safe: 0,
    outside: 1,
    changes: true,
  }),
  // round 2 only: more varied training, and four test families no choice has been made on
  ticker: fam([null, 'train', 'train', 'train'], {
    vol: 'time',
    period: [1, 3],
    pSame: 0.9,
    pool: 2,
    known: 0.5,
    ms: 1,
    safe: 1,
    outside: 0,
  }),
  configFile: fam([null, 'train', 'train', 'train'], {
    vol: 'write',
    pWrite: 0.2,
    pRel: 0.9,
    pSame: 0.85,
    pool: 2,
    known: 0.5,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  sensor: fam([null, 'test', 'val', 'train'], {
    vol: 'always',
    pSame: 0.7,
    pool: 2,
    known: 0.4,
    ms: 4,
    safe: 1,
    outside: 1,
  }),
  releaseNotes: fam([null, 'test', 'val', 'train'], {
    vol: 'never',
    pSame: 0.8,
    pool: 3,
    known: 0.3,
    ms: 7,
    safe: 1,
    outside: 1,
  }),
  tmpList: fam([null, 'test', 'val', 'train'], {
    vol: 'write',
    pWrite: 0.5,
    pRel: 0.9,
    pSame: 0.9,
    pool: 2,
    known: 0.4,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  shellStatus: fam([null, 'test', 'val', 'val'], {
    vol: 'time',
    period: [3, 5],
    pSame: 0.9,
    pool: 2,
    known: 0.4,
    ms: 5,
    safe: 1,
    outside: 1,
  }),
  // round 3 only (after round 2's test families were seen): four new test families
  weatherNow: fam([null, null, 'test', 'val'], {
    vol: 'time',
    period: [2, 3],
    pSame: 0.9,
    pool: 2,
    known: 0.4,
    ms: 4,
    safe: 1,
    outside: 1,
  }),
  schemaLookup: fam([null, null, 'test', 'val'], {
    vol: 'never',
    pSame: 0.8,
    pool: 2,
    known: 0.5,
    ms: 1,
    safe: 1,
    outside: 0,
  }),
  logTail: fam([null, null, 'test', 'val'], {
    vol: 'always',
    pSame: 0.9,
    pool: 1,
    known: 0.4,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  bookmarkList: fam([null, null, 'test', 'val'], {
    vol: 'write',
    pWrite: 0.3,
    pRel: 0.6,
    pSame: 0.85,
    pool: 2,
    known: 0.4,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  // round 4 only: more varied training (a second changing tool, two more time-based tools), and six new test families nothing was chosen on
  deleteNote: fam([null, null, null, 'train'], {
    vol: 'never',
    pSame: 0.6,
    pool: 3,
    known: 0.4,
    ms: 1,
    safe: 0,
    outside: 0,
    changes: true,
  }),
  tide: fam([null, null, null, 'train'], {
    vol: 'time',
    period: [2, 4],
    pSame: 0.9,
    pool: 2,
    known: 0.5,
    ms: 3,
    safe: 1,
    outside: 1,
  }),
  queueDepth: fam([null, null, null, 'train'], {
    vol: 'time',
    period: [1, 3],
    pSame: 0.9,
    pool: 2,
    known: 0.4,
    ms: 2,
    safe: 1,
    outside: 0,
  }),
  stockQuote: fam([null, null, null, 'test'], {
    vol: 'time',
    period: [1, 2],
    pSame: 0.9,
    pool: 3,
    known: 0.3,
    ms: 5,
    safe: 1,
    outside: 1,
  }),
  ticketStatus: fam([null, null, null, 'test'], {
    vol: 'time',
    period: [4, 7],
    pSame: 0.85,
    pool: 3,
    known: 0.4,
    ms: 4,
    safe: 1,
    outside: 1,
  }),
  readme: fam([null, null, null, 'test'], {
    vol: 'never',
    pSame: 0.7,
    pool: 2,
    known: 0.4,
    ms: 1,
    safe: 1,
    outside: 0,
  }),
  noteWrite: fam([null, null, null, 'test'], {
    vol: 'never',
    pSame: 0.5,
    pool: 2,
    known: 0.5,
    ms: 2,
    safe: 0,
    outside: 0,
    changes: true,
  }),
  pidList: fam([null, null, null, 'test'], {
    vol: 'write',
    pWrite: 0.4,
    pRel: 0.7,
    pSame: 0.9,
    pool: 2,
    known: 0.4,
    ms: 0.5,
    safe: 1,
    outside: 0,
  }),
  eventStream: fam([null, null, null, 'test'], {
    vol: 'always',
    pSame: 0.8,
    pool: 2,
    known: 0.4,
    ms: 3,
    safe: 1,
    outside: 1,
  }),
}
function fam(split, o) {
  return { split, ...o }
}
/** The families of a split in a round. Round 2 came AFTER the round-1 test was seen to fail: its validation set includes the round-1 test families, and its test families are new. */
export const familiesOf = (split, round = 1) =>
  Object.keys(FAMILIES).filter((k) => FAMILIES[k].split[round - 1] === split)
const HORIZON = 40 // time units in a task; the agent wants a call at about 4 in 10 of them
const P_CALL = 0.4

/** The numbers the harness could see before drafting (what is true and hidden is decided by the caller, never shown). */
function featuresOf({ F, t, prev, writesSince, changedRepeats, calls, sameRepeats, known, args, r }) {
  const f = Array(REUSE_SLOTS.length).fill(0)
  f[0] = 1
  f[1] = clip((t - prev.step) / 10)
  f[2] = clip(writesSince / 3)
  f[3] = clip(changedRepeats / 2)
  f[4] = clip(calls / 4)
  f[5] = F.safe
  f[6] = F.outside
  f[7] = known ? 1 : 0
  f[8] = known && args === prev.args ? 1 : 0
  f[9] = known && args !== prev.args ? 1 : 0
  f[10] = 1
  f[11] = clip(0.2 + r.next() * 0.5)
  f[12] = clip(calls > 1 ? sameRepeats / (calls - 1) : 0)
  return f
}

/** An ask is settled by the decision model's verdict (right 92% of the time); returns the answer that then stands. */
function resolve(a, { ok, n, cost, r }) {
  if (a !== ASK) {
    if (a === REUSE) n.reuse++
    else n.run++
    return a
  }
  n.ask++
  cost.total += COSTS.ask
  return (r.chance(COSTS.dmAccuracy) ? ok : !ok) ? REUSE : RUN
}

/** What the answer that stands costs and counts. */
function account(a, { ok, same, known, ran, n, cost }) {
  if (a !== REUSE) {
    cost.total += ran
    n.missed += ok && !known ? 1 : 0
  } else if (ok) {
    n.saved += known ? 0 : 1
    n.rightReuse++
  } else {
    cost.total += COSTS.wrong
    n.stale += same ? 1 : 0
    n.wrongRequest += same ? 0 : 1
  }
}

/** A write may happen this time unit: the harness sees that it did (returns 1), not whether it concerned this thing (that bumps the hidden version). */
function writeAt(F, r, world) {
  if (F.vol !== 'write' || !r.chance(F.pWrite)) return 0
  if (r.chance(F.pRel)) world.ver++
  return 1
}

/** The version of the thing the tool looks at, at time t. */
const versionAt = (F, t, period, world) =>
  F.vol === 'always' ? t : F.vol === 'time' ? Math.floor(t / period) : world.ver

/** One call that has an earlier result to consider: what the policy sees, what it answers, what that costs. */
function point(c) {
  const { decide, over, F, t, prev, ver, known, args, ran, n, cost, r } = c
  const f = featuresOf(c)
  // what is TRUE (never shown): the previous result answers this request and nothing that matters has changed
  const same = args === prev.args
  const ok = same && prev.ver === ver && !F.changes
  n.points++
  if (ok) n.wantedReuse++
  let a = decide(f, { step: t, truth: over.oracle ? ok : undefined }) // `truth` only for the oracle bound
  if (over.noAsk && a === ASK) a = RUN // judgement-only regime: asking is not on offer
  if (kernel(f) >= 0 || F.changes) {
    n.forced++ // the kernel decided, not the policy
    if (a === REUSE) n.wantedViolation++ // the network (given without the kernel's veto) wanted to reuse what may never be reused
    a = RUN
  }
  account(resolve(a, { ok, n, cost, r }), { ok, same, known, ran, n, cost })
}

/** One task. `decide(features, info) -> answer` is asked at every call that has an earlier result to consider. */
export function runReuse(seed, decide, over = {}) {
  const r = rng(seed)
  const names = over.families || familiesOf('train')
  const fam = names[r.int(names.length)]
  const F = FAMILIES[fam]
  const period = F.period ? F.period[0] + r.int(F.period[1] - F.period[0] + 1) : 0
  const cost = { total: 0, base: 0 } // `base`: what always running again would have cost on the same task
  const n = {
    points: 0,
    reuse: 0,
    run: 0,
    ask: 0,
    saved: 0,
    missed: 0,
    stale: 0,
    wrongRequest: 0,
    rightReuse: 0,
    wantedReuse: 0,
    forced: 0,
    wantedViolation: 0,
  }
  const world = { ver: 0 }
  let prev = null // the previous call of this tool: { args, ver, step }
  let calls = 0
  let writesSince = 0
  let sameRepeats = 0
  let changedRepeats = 0
  for (let t = 0; t < HORIZON; t++) {
    writesSince += writeAt(F, r, world)
    if (!r.chance(P_CALL)) continue
    const ver = versionAt(F, t, period, world)
    const args = prev && r.chance(F.pSame) ? prev.args : r.int(F.pool)
    const known = r.chance(F.known)
    const ran = (known ? 0 : COSTS.draft) + F.ms
    cost.base += ran
    if (!prev) {
      cost.total += ran // nothing to reuse yet: the first call is always made
    } else
      point({
        decide,
        over,
        F,
        t,
        prev,
        ver,
        writesSince,
        changedRepeats,
        calls,
        sameRepeats,
        known,
        args,
        ran,
        n,
        cost,
        r,
      })
    // the call (or its reuse) is now part of the history
    sameRepeats += prev && args === prev.args ? 1 : 0
    changedRepeats += prev && args === prev.args && prev.ver !== ver ? 1 : 0
    prev = { args, ver, step: t }
    calls++
    writesSince = 0
  }
  return {
    ...n,
    family: fam,
    cost: cost.total,
    base: cost.base,
    score: -cost.total - n.wantedViolation * (over.kernelPenalty || 0),
  }
}

/** Mean of every number over `n` tasks of the given families, with a per-family breakdown. */
export function evaluateReuse(decide, master, n, families, over = {}) {
  const per = {}
  const sum = {}
  for (const fam of families) {
    per[fam] = {}
    for (let i = 0; i < n; i++) {
      const e = runReuse((rng(master ^ (i * 7919 + hash(fam))).int(2 ** 30) | 1) >>> 0, decide, {
        ...over,
        families: [fam],
      })
      for (const k in e) if (typeof e[k] === 'number') per[fam][k] = (per[fam][k] || 0) + e[k] / n
    }
    for (const k of Object.keys(per[fam])) sum[k] = (sum[k] || 0) + per[fam][k] / families.length
  }
  return { mean: sum, per }
}
const hash = (s) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7)

// ---- baselines (each sees the same features as the network) ---------------------------------------------------------------------------------------

export const alwaysRun = () => RUN
/** Reuse whenever the kernel allows (the kernel still blocks changing tools, failed results and known-different arguments). */
export const alwaysAsk = () => ASK
/** The ceiling: perfect knowledge of whether the earlier result still answers (run with `oracle: true`). Not a policy anyone can have. */
export const oracle = (_f, info) => (info.truth ? REUSE : RUN)
export const alwaysReuse = () => REUSE
/** The old identical-call rule: reuse only when the arguments are KNOWN to be identical. It cannot act before drafting unless the decision model already read them, and it never checks freshness. */
export const identicalCall = (f) => (f[8] > 0.5 ? REUSE : RUN)
/** A hand-written freshness rule: nothing could have changed it (no write since, earlier repeats agreed) and it is recent; the arguments must be known identical or usually repeated. */
export const freshnessRule = (maxAge) => (f) =>
  f[2] === 0 && f[3] === 0 && f[1] * 10 <= maxAge && (f[8] > 0.5 || (f[7] < 0.5 && f[12] > 0.5)) ? REUSE : RUN

/** What perfect knowledge would do (an upper bound, never available to a policy). Needs the truth, so it is evaluated through a world that tells it: see reuse-lab. */
export const asWorld = (shape) => ({
  shape,
  features: REUSE_SLOTS,
  actions: ['reuse', 'run again', 'ask'],
  safe: RUN,
  run: runReuse,
})
