// The offline session: one simulated hour of Zod running with no network, no model and no tools. The person comes and goes, edits, waits on an operation;
// routines fall due; the machine gets busy and the battery drains; observations arrive for memory. Each tick has a clean truth (used only to label what the right
// answer was) and a noisy reading (all a reflex ever sees). The feature schemas below turn a reading into a reflex's input and are used by BOTH training and the
// live runtime, so what a reflex learned on is exactly what it is later given.
import { rng } from './rng.js'

export const TICKS = 360 // one tick is 10 seconds
const STAY = { away: 0.94, idle: 0.86, active: 0.9, waiting: 0.8 }
const NEXT = {
  away: { idle: 0.6, active: 0.4 },
  idle: { active: 0.5, away: 0.3, waiting: 0.2 },
  active: { idle: 0.5, waiting: 0.3, away: 0.2 },
  waiting: { active: 0.5, idle: 0.4, away: 0.1 },
}
const clip = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
const log = (x, k) => Math.min(1, Math.log(1 + Math.max(0, x)) / k)

/** What each reflex is given, from a reading of the world. Names and order are the package's input schema. */
export const SCHEMAS = {
  activity: {
    id: 'activity.v1',
    inputs: ['inputRate', 'sinceInput', 'visible', 'pendingOps', 'icmChanges'],
    from: (q) => [clip(q.inputs / 8), log(q.sinceInput, 6), q.visible ? 1 : 0, clip(q.pendingOps / 3), clip(q.icm / 3)],
  },
  progress: {
    id: 'progress.v1',
    inputs: ['changes', 'repeats', 'sinceChange', 'opAge', 'userActive'],
    from: (q) => [
      clip(q.changes / 3),
      clip(q.repeats / 5),
      log(q.sinceChange, 4),
      clip(q.opAge / 30),
      q.inputs > 0.5 ? 1 : 0,
    ],
  },
  initiative: {
    id: 'initiative.v1',
    inputs: ['dueSoon', 'pendingRoutines', 'sinceInput', 'recentWork', 'battery', 'cpu'],
    from: (q) => [
      clip(q.due / 60),
      clip(q.pendingRoutines / 3),
      log(q.sinceInput, 6),
      clip(q.activeRun / 30),
      clip(q.battery),
      clip(q.cpu),
    ],
  },
  memory: {
    id: 'memory.v1',
    inputs: ['similarity', 'repeats', 'size', 'referenced', 'memoryFull'],
    from: (q) => [clip(q.sim), clip(q.rep / 3), clip(q.size), q.ref ? 1 : 0, clip(q.memFull)],
  },
  interaction: {
    id: 'interaction.v1',
    inputs: ['sinceOpen', 'unfinished', 'pendingRoutines', 'recentChange', 'providers', 'sinceInput', 'hurry'],
    from: (q) => [
      log(q.sinceOpen, 5),
      clip(q.unfinished / 4),
      clip(q.pendingRoutines / 3),
      q.recentChange ? 1 : 0,
      q.providers ? 1 : 0,
      log(q.sinceInput, 6),
      q.inputs > 4 ? 1 : 0,
    ],
  },
  resource: {
    id: 'resource.v1',
    inputs: ['cpu', 'frameTime', 'battery', 'queue', 'visible', 'userActive'],
    from: (q) => [
      clip(q.cpu),
      clip(q.frame),
      clip(q.battery),
      clip(q.queue / 5),
      q.visible ? 1 : 0,
      q.inputs > 0.5 ? 1 : 0,
    ],
  },
}

const pickNext = (r, mode) => {
  const x = r.next()
  let acc = 0
  for (const [m, p] of Object.entries(NEXT[mode])) {
    acc += p
    if (x < acc) return m
  }
  return Object.keys(NEXT[mode]).at(-1)
}

const inputsFor = (r, mode) =>
  mode === 'active'
    ? 1 + r.int(7)
    : mode === 'waiting'
      ? r.chance(0.2)
        ? 1
        : 0
      : mode === 'idle'
        ? r.chance(0.03)
          ? 1
          : 0
        : 0

/** An operation that moves, stalls or repeats in turn: the thing the progress reflex has to read. */
const newOp = (r) => ({
  segs: Array.from({ length: 2 + r.int(3) }, (_, i) => ({
    phase: i === 0 ? 'changing' : ['changing', 'stalled', 'repeating'][r.int(3)],
    len: 3 + r.int(10),
  })),
  i: 0,
  age: 0,
  sinceChange: 0,
})
const stepOp = (r, op) => {
  const seg = op.segs[op.i]
  const changes = seg.phase === 'changing' ? 1 + r.int(3) : r.chance(0.1) ? 1 : 0
  const repeats = seg.phase === 'repeating' ? 2 + r.int(4) : r.chance(0.05) ? 1 : 0
  op.sinceChange = changes > 0 ? 0 : op.sinceChange + 1
  op.age++
  const view = { phase: seg.phase, changes, repeats, sinceChange: op.sinceChange, age: op.age }
  if (--seg.len <= 0 && ++op.i >= op.segs.length) return { view, done: true }
  return { view, done: false }
}

const newObs = (r, memFull) => {
  const x = r.next()
  const cls = x < 0.4 ? 'novel' : x < 0.8 ? 'dup' : 'noise'
  const s = { novel: [0.15, 0.12], dup: [0.88, 0.08], noise: [0.5, 0.25] }[cls]
  return {
    cls,
    sim: clip(s[0] + r.gauss() * s[1]),
    rep: cls === 'dup' ? 1 + r.int(3) : 0,
    size: clip(cls === 'noise' ? r.next() * 0.3 : 0.3 + r.next() * 0.7),
    ref: cls === 'dup' ? r.chance(0.6) : r.chance(0.1),
    memFull,
  }
}

/** The reading a reflex gets: the truth, blurred. `noise` is how bad the sensors are. */
function sense(r, c, noise) {
  const g = (k) => r.gauss() * noise * k
  const op = c.op || { changes: 0, repeats: 0, sinceChange: 0, age: 0 }
  const o = c.obs
  return {
    inputs: Math.max(0, c.inputs + g(2)),
    sinceInput: Math.max(0, c.sinceInput + g(3)),
    visible: r.chance(noise * 0.5) ? !c.visible : c.visible,
    pendingOps: Math.max(0, c.pendingOps + g(1)),
    icm: Math.max(0, c.icm + g(1)),
    changes: Math.max(0, op.changes + g(1)),
    repeats: Math.max(0, op.repeats + g(1.5)),
    sinceChange: Math.max(0, op.sinceChange + g(2)),
    age: Math.max(0, op.age),
    opAge: Math.max(0, op.age),
    due: Math.max(0, c.due + g(5)),
    pendingRoutines: c.pendingRoutines,
    activeRun: Math.max(0, c.activeRun + g(3)),
    battery: clip(c.battery + g(0.1)),
    cpu: clip(c.cpu + g(0.4)),
    frame: clip(c.frame + g(0.4)),
    queue: Math.max(0, c.queue + g(1)),
    sinceOpen: c.sinceOpen,
    unfinished: c.unfinished,
    providers: c.providers,
    recentChange: c.recentChange,
    sim: o ? clip(o.sim + g(0.3)) : 0,
    rep: o ? o.rep : 0,
    size: o ? clip(o.size + g(0.3)) : 0,
    ref: o ? o.ref : false,
    memFull: o ? o.memFull : 0,
  }
}

/** The person's mode moves on; returns whether they just arrived. */
function moveMode(r, s) {
  const prev = s.mode
  if (!r.chance(STAY[s.mode])) s.mode = pickNext(r, s.mode)
  const opened = prev === 'away' && s.mode !== 'away'
  s.sinceOpen = opened ? 0 : s.sinceOpen + 1
  s.inputs = inputsFor(r, s.mode)
  s.sinceInput = s.inputs > 0 ? 0 : s.sinceInput + 1
  if (s.mode === 'active') s.run++
  else if (prev === 'active') {
    s.lastRun = s.run
    s.run = 0
  }
  return opened
}

/** The operation (if any) moves one step; returns what it looks like this tick. */
function moveOp(r, s) {
  if (!s.op && r.chance(0.015)) s.op = newOp(r)
  if (!s.op) return null
  const st = stepOp(r, s.op)
  if (st.done) s.op = null
  return st.view
}

/** The machine: a spike now and then, the battery draining. */
function moveMachine(r, s) {
  if (s.spike > 0) s.spike--
  else if (r.chance(0.04)) s.spike = 3
  s.battery -= 0.0008
  return clip(0.12 + (s.mode === 'active' ? 0.2 : 0) + (s.spike > 0 ? 0.5 : 0) + r.next() * 0.1)
}

const icmFor = (r, mode) => (mode === 'active' ? r.int(3) : r.chance(0.05) ? 1 : 0)
const pendingOpsFor = (r, mode) => (mode === 'waiting' ? 1 + r.int(2) : r.chance(0.05) ? 1 : 0)
const dueOf = (routines, t) => Math.min(99, ...routines.filter((x) => x > t).map((x) => x - t))
const pendingOf = (routines, t) => routines.filter((x) => x <= t && t - x < 40).length

/** One hour, from a seed: `{ clean, raw }` per tick. The same seed always gives the same hour. */
export function makeSession(seed, over = {}) {
  const noise = over.noise ?? 0.15
  const r = rng(seed)
  const routines = Array.from({ length: 2 + r.int(3) }, () => r.int(TICKS))
  const base = { unfinished: r.int(5), providers: r.chance(0.3) ? 1 : 0 }
  const s = {
    mode: 'away',
    inputs: 0,
    sinceInput: 99,
    run: 0,
    lastRun: 0,
    battery: 0.3 + r.next() * 0.7,
    spike: 0,
    op: null,
    sinceOpen: 99,
    sinceIcm: 99,
  }
  const ticks = []
  for (let t = 0; t < TICKS; t++) {
    const opened = moveMode(r, s)
    const icm = icmFor(r, s.mode)
    s.sinceIcm = icm > 0 ? 0 : s.sinceIcm + 1
    const op = moveOp(r, s)
    const cpu = moveMachine(r, s)
    const pendingOps = pendingOpsFor(r, s.mode)
    const obs = r.chance(0.08) ? newObs(r, clip(t / TICKS + r.next() * 0.2)) : null
    const clean = {
      mode: s.mode,
      inputs: s.inputs,
      sinceInput: s.sinceInput,
      visible: s.mode !== 'away',
      pendingOps,
      icm,
      recentChange: s.sinceIcm < 6,
      op,
      opened,
      due: dueOf(routines, t),
      pendingRoutines: pendingOf(routines, t),
      activeRun: s.mode === 'active' ? s.run : s.lastRun,
      battery: clip(s.battery),
      cpu,
      frame: clip(0.25 + cpu * 0.7 + r.next() * 0.05),
      queue: pendingOps + (s.spike > 0 ? 2 : 0),
      sinceOpen: s.sinceOpen,
      obs,
      ...base,
    }
    ticks.push({ clean, raw: sense(r, clean, noise) })
  }
  return ticks
}
