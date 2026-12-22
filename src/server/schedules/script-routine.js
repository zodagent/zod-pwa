// ── Running a routine's file: the script sandbox, the capability kernel, and nobody to ask ──────────────────────────────────────────
// A routine is one function (shared/routine.js) that runs in the same sandbox as routine_run (capability/script.js), so every call it makes
// goes through the capability kernel: the person's off / ask / allow for each capability, validation, the effect record, and what only the
// person may decide (shared/person-only.js), which no routine can do.
//
// It is PLANNED first (real reads, recorded changes), then run for real:
//   unattended (the clock, or a click that is not an approval of its effects)  nothing that needs a person can run, so a plan that has one
//                                    does not start at all and says which; only capabilities set to allow are used. No change is half done.
//   attended (routine_run, after the person said Allow on the card of the effects)  the planned effects are approved for this run.
// An effect the plan did not foresee (the data moved in between) runs only if it needs no one.

import { routineBody } from '../../shared/routine.js'
import { registry } from '../capability/bridge.js'
import { needingApproval } from '../capability/do-approval.js'
import { keyOf, planScript, runScript } from '../capability/script.js'

// where a run gets its registry, its approval chain and its capabilities: overridable so a test needs no app around it
export const hooks = {
  reg: registry,
  boot: async () => (await import('./capabilities.js')).refreshCapabilities(),
  reach: async () => (await import('../agent/core-tools.js')).extraApprovalFor,
}

/**
 * What this routine would do, and which of it needs a person. `ensure: false` when the registry is already complete (a chat).
 * @param {{ id: string, source: string }} routine
 * @param {{ ensure?: boolean, signal?: any, input?: any }} [opts]
 */
async function planRoutine(routine, { ensure = true, signal, input } = {}) {
  if (ensure) await hooks.boot()
  const plan = await planScript({
    code: routineBody(routine.source),
    reg: hooks.reg,
    input,
    signal,
    chain: [routine.id],
  })
  if (!plan.ok) return { ok: false, error: plan.error }
  const reach = await hooks.reach()
  const needing = await needingApproval(plan.effects, reach, hooks.reg)
  return { ok: true, effects: plan.effects, nested: plan.nested || [], needing, reach }
}

/**
 * Run the file for real. -> { ok, value | error, changes, needsApproval? }: no model was asked.
 * @param {{ id: string, source: string }} routine
 * @param {{ attended?: boolean, ensure?: boolean, signal?: any, input?: any, onEvent?: (e: any) => void }} [opts]
 */
export async function runRoutine(routine, { attended = false, ensure = true, signal, input, onEvent } = {}) {
  const plan = await planRoutine(routine, { ensure, signal, input })
  if (!plan.ok) return { ok: false, error: plan.error, changes: [] }
  if (!attended && plan.needing.length)
    return {
      ok: false,
      needsApproval: plan.needing.map((e) => String(e.text).split('\n')[0]),
      error: `${plan.needing.length} change${plan.needing.length === 1 ? '' : 's'} need${plan.needing.length === 1 ? 's' : ''} a person's approval and nobody is watching, so nothing was done: allow ${[...new Set(plan.needing.map((e) => e.id))].join(', ')} in the capability settings, or run it from a chat`,
      changes: [],
    }
  const r = await runScript({
    code: routineBody(routine.source),
    reg: hooks.reg,
    mode: 'real',
    input,
    approved: new Set(attended ? plan.effects.map((e) => keyOf(e.id, e.args)) : []),
    routineHashes: Object.fromEntries(plan.nested.map((n) => [n.id, n.hash])),
    signal,
    source: 'routine',
    why: routine.id,
    chain: [routine.id],
    onEvent,
    // data can move between the plan and the run: a change the plan did not foresee runs only if it needs no one
    alsoAllow: async (effect) => (await needingApproval([effect], plan.reach, hooks.reg)).length === 0,
  })
  return { ok: r.ok, value: r.value, error: r.error, changes: r.changes }
}
