// Six offline reflexes, each a small decision over a fixed vocabulary, each with the hand-written rule it has to beat. The "right answer" at every tick is
// worked out from the session's clean truth; the reflex only ever sees the noisy reading. These answers are written by hand, so a reflex that learns them has
// shown it can read noisy signals as well as or better than a rule, not that the answers are what a person would want: only real use can show that.
import { makeSession, SCHEMAS } from './session.js'

const costOf = (rows) => rows // cost[right answer][chosen]: what choosing `chosen` costs when `right` was the answer

/** What counts as the right answer, which moves are costly, and the rule baseline, per reflex. */
export const SPECS = {
  activity: {
    vocab: ['idle', 'active', 'waiting'],
    null: 'idle',
    points: (t) => [
      { x: t, label: { away: 'idle', idle: 'idle', active: 'active', waiting: 'waiting' }[t.clean.mode] },
    ],
    cost: costOf({ idle: [0, 1, 1], active: [3, 0, 1], waiting: [2, 1, 0] }),
    rule: ([input, , , pendingOps]) => (input > 0.1 ? 1 : pendingOps > 0.3 ? 2 : 0),
  },
  progress: {
    vocab: ['changing', 'stalled', 'repeating'],
    null: 'changing',
    points: (t) => (t.clean.op ? [{ x: t, label: t.clean.op.phase }] : []),
    cost: costOf({ changing: [0, 2, 2], stalled: [3, 0, 1], repeating: [4, 1, 0] }),
    rule: ([changes, repeats, sinceChange]) => (repeats > 0.3 ? 2 : changes < 0.1 && sinceChange > 0.3 ? 1 : 0),
  },
  initiative: {
    // Do something internal now, soon, later, or stay quiet. Interrupting someone who has just been working hard costs the most.
    vocab: ['stay_quiet', 'act_now', 'soon', 'later'],
    null: 'stay_quiet',
    points: (t) => {
      const c = t.clean
      const idleLong = c.sinceInput >= 6
      const deep = c.activeRun >= 12 && c.sinceInput < 18
      let label = 'stay_quiet'
      if (c.pendingRoutines > 0) label = idleLong && !deep ? 'act_now' : 'soon'
      else if (c.due <= 10) label = 'later'
      return [{ x: t, label }]
    },
    cost: costOf({ stay_quiet: [0, 4, 1, 1], act_now: [2, 0, 1, 2], soon: [1, 5, 0, 1], later: [0, 3, 1, 0] }),
    rule: ([dueSoon, pendingRoutines, sinceInput]) =>
      pendingRoutines > 0.1 ? (sinceInput > 0.32 ? 1 : 2) : dueSoon < 0.17 ? 3 : 0,
  },
  memory: {
    // keep a new observation, merge a repeat into what is already there, or drop noise.
    vocab: ['keep', 'merge', 'drop'],
    null: 'keep',
    points: (t) =>
      t.clean.obs ? [{ x: t, label: { novel: 'keep', dup: 'merge', noise: 'drop' }[t.clean.obs.cls] }] : [],
    cost: costOf({ keep: [0, 3, 6], merge: [1, 0, 2], drop: [1, 1, 0] }),
    rule: ([similarity]) => (similarity > 0.75 ? 1 : similarity < 0.35 ? 0 : 2),
  },
  interaction: {
    // On opening, and now and then while the person is around: say nothing, give a status, show what is pending, offer to resume, or acknowledge.
    vocab: ['stay_silent', 'status_summary', 'show_pending', 'suggest_resume', 'acknowledge'],
    null: 'stay_silent',
    points: (t, i) => {
      const c = t.clean
      if (!c.opened && !(i % 18 === 0 && c.mode !== 'away')) return []
      return [{ x: t, label: interactionLabel(c) }]
    },
    cost: costOf({
      stay_silent: [0, 2, 2, 2, 1],
      status_summary: [3, 0, 1, 1, 1],
      show_pending: [3, 1, 0, 1, 1],
      suggest_resume: [3, 1, 1, 0, 1],
      acknowledge: [2, 1, 1, 1, 0],
    }),
    rule: ([, unfinished, pending, recentChange, , , hurry]) =>
      hurry > 0.5 ? 0 : unfinished > 0.1 ? 3 : pending > 0.1 ? 2 : recentChange > 0.5 ? 1 : 0,
  },
  resource: {
    // How much background work to allow: full, reduced or minimal. Never starve the person who is working while the machine is fine.
    vocab: ['full', 'reduced', 'minimal'],
    null: 'full',
    points: (t) => {
      const c = t.clean
      const load = 0.6 * c.cpu + 0.4 * c.frame
      const working = c.inputs > 0.5
      let label = 'full'
      if (c.battery < 0.2 || load > 0.75) label = working && load <= 0.75 ? 'reduced' : 'minimal'
      else if (load > 0.5 || (c.battery < 0.4 && !working)) label = 'reduced'
      return [{ x: t, label }]
    },
    cost: costOf({ full: [0, 1.5, 3], reduced: [2, 0, 1.5], minimal: [4, 2, 0] }),
    rule: ([cpu, frame, battery]) => {
      const load = 0.6 * cpu + 0.4 * frame
      return battery < 0.2 || load > 0.75 ? 2 : load > 0.5 ? 1 : 0
    },
  },
}

/** What to bring up: nothing if the person is in a hurry; on arrival, the most useful thing; later, only what has changed. */
function interactionLabel(c) {
  if (c.inputs > 4) return 'stay_silent'
  if (c.opened) {
    if (c.unfinished > 0) return 'suggest_resume'
    if (c.pendingRoutines > 0) return 'show_pending'
    return c.recentChange || !c.providers ? 'status_summary' : 'stay_silent'
  }
  if (c.pendingRoutines > 0 && c.mode === 'idle') return 'show_pending'
  return c.recentChange ? 'acknowledge' : 'stay_silent'
}

export const REFLEXES = Object.keys(SPECS)

/** A world the trainer, the study and the package code can use unchanged. */
function reflexWorld(name) {
  const spec = SPECS[name]
  const schema = SCHEMAS[name]
  const nullIdx = spec.vocab.indexOf(spec.null)
  const hidden = 6
  return {
    shape: { inputs: schema.inputs.length, hidden, outputs: spec.vocab.length },
    features: schema.inputs,
    actions: spec.vocab,
    safe: nullIdx,
    capability: name,
    inputSchema: schema.id,
    vocab: `${name}.actions.v1`,
    nullAction: spec.null,
    abstainAction: null,
    kind: 'reflex',
    rules: { rule: (f) => spec.rule(f), [`always ${spec.null}`]: () => nullIdx },
    ruleName: 'rule',
    training: { generations: 100, pop: 64, episodes: 16, sigma: 0.15, rate: 6 },
    shifts: [
      { label: 'as trained', over: {} },
      { label: 'noisier sensors (0.30)', over: { noise: 0.3 } },
      { label: 'cleaner sensors (0.05)', over: { noise: 0.05 } },
    ],
    run(seed, decide, over = {}) {
      const pts = pointsOf(name, seed, over.noise ?? 0.15)
      let cost = 0
      let right = 0
      let acts = 0
      for (const p of pts) {
        const a = decide(p.f)
        cost += spec.cost[spec.vocab[p.label]][a]
        right += a === p.label ? 1 : 0
        acts += a === nullIdx ? 0 : 1
      }
      const n = pts.length
      return { score: n ? (-cost / n) * 10 : 0, accuracy: n ? right / n : 0, wakeups: n ? acts / n : 0, points: n }
    },
  }
}

// A session depends only on its seed and the sensor noise, never on the policy, so the prepared decision points (input vector and right answer) are kept:
// every candidate in a generation replays the same hours without rebuilding them.
const prepared = new Map()
function pointsOf(name, seed, noise) {
  const key = `${name}:${seed}:${noise}`
  let pts = prepared.get(key)
  if (!pts) {
    const spec = SPECS[name]
    pts = []
    makeSession(seed, { noise }).forEach((t, i) => {
      for (const p of spec.points(t, i))
        pts.push({ f: SCHEMAS[name].from(p.x.raw), label: spec.vocab.indexOf(p.label) })
    })
    if (prepared.size > 600) prepared.clear()
    prepared.set(key, pts)
  }
  return pts
}

export const REFLEX_WORLDS = Object.fromEntries(REFLEXES.map((n) => [n, reflexWorld(n)]))
