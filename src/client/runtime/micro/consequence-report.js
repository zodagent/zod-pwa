// What the decision notes say about what the network SEES and what its interventions led to. Four parts, and a list of what the notes cannot say yet:
//   inputs        each of the twelve step numbers: how often zero, range, mean (is the state the network reads ever anything but flat?)
//   knownness     how often the real harness knew what the network is meant to weigh (a plan has run, the decision model gave a "done" number)
//   margins       how far its choice leads the next one (the takeover threshold is read against this)
//   interventions what "model in charge" did (ctl 1 ended a run, ctl 2 handed a step on) and, where the next cycle exists, whether the following step worked
import { STEP_SLOTS } from '../browser-hub/policy-state.js'

const share = (n, of) => (of ? n / of : 0)
const quantile = (xs, q) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(q * xs.length))] : 0)

function slotStats(rows, i) {
  const v = rows.map((r) => r[`s${i}`])
  const mean = v.reduce((a, b) => a + b, 0) / v.length
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length)
  return {
    slot: STEP_SLOTS[i],
    zero: share(v.filter((x) => x === 0).length, v.length),
    min: Math.min(...v),
    max: Math.max(...v),
    mean,
    sd,
  }
}

function interventions(shadow, cycles) {
  const out = { ended: 0, handed: 0, handedNext: 0, handedWorked: 0 }
  for (const r of shadow) {
    if (r.ctl === 1) out.ended++
    if (r.ctl !== 2) continue
    out.handed++
    const next = cycles.find((c) => c.t > r.t && c.step === r.step + 1 && c.t - r.t < 300000)
    if (!next) continue
    out.handedNext++
    if (next.lastOk === 1) out.handedWorked++
  }
  return out
}

/**
 * The reuse shadow (notes with `ru`): how often the small network would have reused the earlier result, run again or asked, and, for the calls the NEXT cycle shows really ran,
 * whether they returned the same thing (`rv` 1) or something else (0). `reuseWouldBeWrong` is a reuse answer where the real call then returned a different result.
 */
function reuseSection(rows) {
  const mine = rows.filter((r) => r.k === 'cycle' && Number.isFinite(r.ru))
  const by = [0, 0, 0].map((_, a) => mine.filter((r) => r.ru === a))
  const checked = (list) => list.filter((r) => r.rvNext === 0 || r.rvNext === 1)
  const sorted = rows.filter((r) => r.k === 'cycle').sort((a, b) => a.t - b.t)
  for (const r of mine) {
    const next = sorted.find((c) => c.t > r.t && c.step === r.step + 1 && c.t - r.t < 300000)
    r.rvNext = next && Number.isFinite(next.rv) ? next.rv : -1
  }
  const counts = by.map((l) => ({
    n: l.length,
    checked: checked(l).length,
    same: checked(l).filter((r) => r.rvNext === 1).length,
  }))
  return {
    n: mine.length,
    reuse: counts[0],
    run: counts[1],
    ask: counts[2],
    reuseWouldBeWrong: counts[0].checked - counts[0].same,
    note: 'only the simulator has shown this network to be useful, and only with asking; nothing here acts on it',
  }
}

/** @param {any[]} rows the notes (traces/rows.json) */
export function consequenceReport(rows) {
  const cycles = rows.filter((r) => r.k === 'cycle').sort((a, b) => a.t - b.t)
  const shadow = cycles.filter((r) => Number.isFinite(r.net) && Number.isFinite(r.s0))
  if (!shadow.length) return { shadow: 0 }
  const margins = shadow
    .map((r) => r.netMargin)
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const withExtras = shadow.filter((r) => r.pk !== undefined)
  return {
    shadow: shadow.length,
    inputs: STEP_SLOTS.map((_, i) => slotStats(shadow, i)),
    knownness: {
      withExtras: withExtras.length,
      planRan: share(withExtras.filter((r) => r.pk === 1).length, withExtras.length),
      modelGaveDone: share(withExtras.filter((r) => r.mdk === 1).length, withExtras.length),
      limited: share(withExtras.filter((r) => r.lim > 0).length, withExtras.length),
    },
    margins: {
      p10: quantile(margins, 0.1),
      p50: quantile(margins, 0.5),
      p90: quantile(margins, 0.9),
      atLeast025: share(margins.filter((m) => m >= 0.25).length, margins.length),
    },
    interventions: interventions(shadow, cycles),
    reuse: reuseSection(rows),
    notRecorded: [
      'API cost of a step',
      'work left unfinished when a run ended',
      'delayed outcome of a run',
      'work destroyed',
    ],
  }
}
