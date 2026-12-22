// ── The decision benchmark: how well a model decides Zod's next step from a state ───────────────────────────────────────────────
// Runs every case (bench-cases.js) through a T1 adapter and scores the answer: which step it chose, whether the reply was usable at all (what an
// escalation would see), and how long it took. Used by `bun run bench:decision` and by the app's own Test button (GET /api/models?for=benchmark),
// so a model is judged with the same cases wherever it runs.
import { CASES } from './bench-cases.js'
import { validateDecision } from './contract.js'

const stubTools = new Map(
  ['files_list', 'files_read', 'routine_run', 'web_search'].map((n) => [
    n,
    { name: n, description: n, parameters: { type: 'object', properties: {} } },
  ]),
)
export const benchTools = () => stubTools

// the name a decision answers to in the cases: a capability, a control tool, or plain words
const nameOf = (d) =>
  d.op === 'act'
    ? d.calls[0].capability
    : d.op === 'generate'
      ? 'write_words'
      : d.op === 'construct'
        ? 'delegate_call'
        : d.op === 'ask'
          ? 'ask_person'
          : d.op

const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0)
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] ?? 0

/** @param {{ decide: Function }} t1 */
export async function runBench(t1, { cases = CASES, signal } = {}) {
  const rows = []
  for (const c of cases) {
    const t = performance.now()
    let name = 'error'
    let usable = false
    try {
      const r = await t1.decide({ state: c.state, signal })
      const v = r.raw ? validateDecision(r.raw) : { ok: false }
      usable = v.ok
      if (v.ok) name = nameOf(r.raw)
      // a capability that needs arguments is chosen, then written by the specialist: it counts as that capability
      if (v.ok && r.raw.op === 'construct' && c.expect.any.includes(r.raw.for)) name = r.raw.for
      if (v.ok && r.raw.op === 'generate' && c.expect.any.includes('words')) name = 'words'
      if (v.ok && r.raw.op === 'finish' && c.expect.any.includes('words')) name = 'words'
    } catch (e) {
      name = `error: ${String(e?.message || e).slice(0, 80)}`
    }
    rows.push({
      kind: c.kind,
      objective: c.state.objective,
      got: name,
      ok: c.expect.any.includes(name),
      usable,
      ms: Math.round(performance.now() - t),
    })
  }
  const by = {}
  for (const r of rows) {
    const k = (by[r.kind] ||= { n: 0, ok: 0, unusable: 0, ms: [] })
    k.n++
    k.ok += r.ok ? 1 : 0
    k.unusable += r.usable ? 0 : 1
    k.ms.push(r.ms)
  }
  const kinds = Object.fromEntries(
    Object.entries(by).map(([k, v]) => [
      k,
      { cases: v.n, accuracy: pct(v.ok, v.n), unusable: pct(v.unusable, v.n), p50: q(v.ms, 0.5), p95: q(v.ms, 0.95) },
    ]),
  )
  const all = rows.map((r) => r.ms)
  return {
    cases: rows.length,
    accuracy: pct(rows.filter((r) => r.ok).length, rows.length),
    unusable: pct(rows.filter((r) => !r.usable).length, rows.length),
    p50: q(all, 0.5),
    p95: q(all, 0.95),
    kinds,
    rows,
  }
}
