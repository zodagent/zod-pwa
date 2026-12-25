// The heartbeat world: one simulated hour of a harness that is mostly idle, sometimes working, with silent trouble (provider slowdown, a dropped daemon, a
// stalled run) that nothing announces. The policy picks how long to sleep after each beat. Beats cost battery; trouble found late, while a run is working,
// burns model calls (a stalled run keeps asking the model what to do). Every rate is an assumption written down here, to be swept, not measured.
import { rng } from './rng.js'

// Next sleep after a beat, in seconds. 0 = asleep: no timer at all, only an event (the person speaks, a run starts) wakes the harness.
export const PULSE_ACTIONS = ['asleep', 'slow30', 'mid5', 'fast1']
export const PULSE_FEATURES = [
  'working',
  'sinceInput',
  'sinceTrouble',
  'troubleRecent',
  'level0',
  'level1',
  'level2',
  'level3',
]
const SLEEP = [0, 30, 5, 1]
export const PULSE_DEFAULTS = {
  seconds: 3600,
  idleGap: 700, // mean seconds of quiet between work bursts
  burst: 260, // mean seconds a run keeps working
  troubleWork: 1 / 240, // trouble per second while working
  troubleIdle: 1 / 2400, // and while idle
  burstiness: 4, // trouble is this many times likelier for 120 s after trouble
  callsPerSecond: 0.1, // model calls burned per second of undetected trouble in a working run
  beatCost: 0.004, // a beat's cost in call units: battery and a wakeup, not a model call
}

/** The day's shape, drawn up front so that every policy lives through the same hour: when runs work. */
function makeBursts(r, c) {
  const bursts = []
  for (let t = r.expo(c.idleGap); t < c.seconds; ) {
    const len = Math.max(20, r.expo(c.burst))
    bursts.push([t, t + len])
    t += len + r.expo(c.idleGap)
  }
  return bursts
}

const featuresOf = (s, working) => [
  working ? 1 : 0,
  Math.min(1, Math.log(1 + s.sinceInput) / 8),
  Math.min(1, Math.log(1 + s.sinceTrouble) / 8),
  s.recent / 3,
  ...[0, 1, 2, 3].map((l) => (s.level === l ? 1 : 0)),
]

/** A beat: look for trouble (finding it clears it), then let the policy choose how long to sleep. */
function beat(s, t, working, decide) {
  s.beats++
  if (s.hidden) {
    s.hidden = false
    s.found++
    s.recent = Math.min(3, s.recent + 1)
  }
  s.level = decide(featuresOf(s, working))
  s.nextBeat = s.level === 0 ? Number.POSITIVE_INFINITY : t + SLEEP[s.level]
}

/** One second: trouble may start; unseen trouble in a working run burns calls; a due beat looks; then the clocks move on. */
function tick(r, c, s, t, working, decide) {
  const p = (working ? c.troubleWork : c.troubleIdle) * (s.sinceTrouble < 120 ? c.burstiness : 1)
  if (!s.hidden && r.next() < p) {
    s.hidden = true
    s.sinceTrouble = 0
  }
  if (s.hidden && working) {
    s.wastedCalls += c.callsPerSecond
    s.lateSeconds++
  }
  if (t >= s.nextBeat) beat(s, t, working, decide)
  if (s.hidden && !working && !Number.isFinite(s.nextBeat)) s.missedAsleep++
  s.sinceInput = working ? 0 : s.sinceInput + 1
  s.sinceTrouble++
  if (s.sinceTrouble > 600) s.recent = 0
}

/**
 * @param {number} seed
 * @param {(f: number[]) => number} decide returns an index into PULSE_ACTIONS
 * @param {Partial<typeof PULSE_DEFAULTS>} [over]
 */
export function runPulse(seed, decide, over = {}) {
  const c = { ...PULSE_DEFAULTS, ...over }
  const r = rng(seed)
  const bursts = makeBursts(r, c)
  const workingAt = (t) => bursts.some(([a, b]) => t >= a && t < b)
  const s = {
    beats: 0,
    wastedCalls: 0,
    lateSeconds: 0,
    found: 0,
    missedAsleep: 0,
    sinceInput: 1e9,
    sinceTrouble: 1e9,
    recent: 0,
    level: 0,
    nextBeat: 0,
    hidden: false,
  }
  for (let t = 0; t < c.seconds; t++) {
    const working = workingAt(t)
    if (working && !workingAt(t - 1)) {
      s.sinceInput = 0
      s.nextBeat = Math.min(s.nextBeat, t) // an event: a run started, so the harness wakes and looks now
    }
    tick(r, c, s, t, working, decide)
  }
  const cost = s.wastedCalls + s.beats * c.beatCost
  return {
    score: -cost,
    beats: s.beats,
    wastedCalls: s.wastedCalls,
    lateSeconds: s.lateSeconds,
    found: s.found,
    missedAsleep: s.missedAsleep,
    cost,
  }
}
