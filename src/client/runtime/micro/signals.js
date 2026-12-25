// What the page really knows, turned into the reading the reflexes were trained on (the same fields and units as the simulated hour in session.js). Pure: the page
// side (nervousLive.js) gathers the facts and calls readingFrom(). A fact the page cannot see is given as nothing (0), never as a guess.
export const UNIT = 10000 // the reflexes think in 10-second ticks
const clip = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))

/** A time in a routine's `nextRunAt`: milliseconds, seconds or a date text. NaN when it is none of those. */
const atOf = (v) => (typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : Date.parse(v))

/** Ticks until the next routine falls due (99 = none soon), and how many fell due in the last ~7 minutes (still waiting for the person). */
export function routineTiming(routines, nowMs) {
  let due = 99
  let pending = 0
  for (const r of routines || []) {
    const at = r?.on ? atOf(r.nextRunAt) : Number.NaN
    if (!Number.isFinite(at)) continue
    const d = (at - nowMs) / UNIT
    if (d > 0) due = Math.min(due, d)
    else if (-d < 40) pending++
  }
  return { due: Math.min(99, due), pending }
}

/** How many ticks of input there were: events counted on a log scale, 1 event is 1, a burst of typing is 5 or more, at most 8 (like the simulated hour). */
export const inputLevel = (events) => (events > 0 ? Math.min(8, Math.ceil(Math.log2(1 + events))) : 0)

/**
 * @param {{ now: number, events: number, lastInputAt: number, runStartAt: number, visible: boolean, running: number, routines: any[], battery: number | null,
 *   longTaskFraction: number, providers: boolean, openedAt: number }} f
 */
export function readingFrom(f) {
  const { due, pending } = routineTiming(f.routines, f.now)
  const cpu = clip(0.1 + 2 * f.longTaskFraction)
  const inputs = inputLevel(f.events)
  return {
    inputs,
    sinceInput: Math.max(0, (f.now - f.lastInputAt) / UNIT),
    visible: f.visible,
    pendingOps: f.running,
    icm: 0,
    changes: 0,
    repeats: 0,
    sinceChange: 0,
    opAge: 0,
    due,
    pendingRoutines: pending,
    activeRun: f.runStartAt ? Math.max(0, (f.lastInputAt - f.runStartAt) / UNIT) : 0,
    battery: f.battery ?? 1, // no battery to report (a desktop): treated as full
    cpu,
    frame: clip(0.25 + cpu * 0.7),
    queue: f.running,
    sinceOpen: Math.max(0, (f.now - f.openedAt) / UNIT),
    unfinished: 0, // nothing in the page says what was left unfinished: claimed as none
    providers: f.providers ? 1 : 0,
    recentChange: false,
    sim: 0,
    rep: 0,
    size: 0,
    ref: false,
    memFull: 0,
  }
}

/** The lines the home composer may show in turn: each real message, then a stock hint, so the real ones come round often but never crowd the rest out. */
export function hintList(local, stock) {
  return local.length ? stock.flatMap((h) => [...local, h]) : stock
}
