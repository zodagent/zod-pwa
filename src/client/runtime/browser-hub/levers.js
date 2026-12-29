// Two ways for System 3 to REMOVE model requests, both off unless the person switches them on (modelCanReplay, modelCanRender; each needs "model in charge"), both only for calls that merely
// look and never for what came from outside:
//   replay  a request made before, answered the same way before: the next call of that habit is made as it was (its arguments kept on this device), so the decision model is not asked which
//           tool and the chat model is not asked to write its arguments;
//   render  a reply that is only the results of tools that look and are the harness's own: it is put together from them, so the chat model is not asked to write it.
// Whether to use either is System 3's call, made from numbers; what is allowed is checked here, in code, before and whatever it chose. The gate, approvals and budget are untouched: a replayed
// call is an ordinary call that passes the gate.
import { riskOf } from './agent-tools.js'
import { fromOutside, ruleFlag } from './decide.js'
import { sequenceOf } from './habits.js'

export const RENDER_MAX = 600 // characters of tool results a rendered reply may hold

const allowedTool = (name, args) => riskOf(name, args) === 'safe' && !ruleFlag(name, args)

/**
 * The next call of the habit, or null: the run so far must be exactly the habit's first steps, none of them failed, the tool must be on offer, only looking, and clear of the
 * rules. A habit with no kept arguments (kept only while replay is on) cannot be replayed.
 * @returns {{ name: string, args: any } | null}
 */
export function nextReplay(run, habit) {
  const calls = habit?.calls
  if (!Array.isArray(calls)) return null
  const mine = run.history.slice(run.before)
  const done = sequenceOf(mine)
  if (
    done.length >= calls.length ||
    done.some((n, i) => n !== calls[i].name) ||
    mine.some((h) => h.gist.includes('-> failed'))
  )
    return null
  const next = calls[done.length]
  if (!next || !run.tools?.some((t) => t.function.name === next.name) || !allowedTool(next.name, next.args)) return null
  return { name: next.name, args: next.args }
}

/** The reply put together from this run's results, or null when it may not be: every step worked, looked only, came from the harness itself, and the results are short. */
export function renderOf(run) {
  const mine = run.history.slice(run.before)
  const names = sequenceOf(mine)
  if (!names.length || !run.last?.ok || mine.some((h) => h.gist.includes('-> failed'))) return null
  if (!names.every((n) => riskOf(n) === 'safe' && !fromOutside(n))) return null
  const text = `Here is what I found:\n${(run.outputs || []).map((o) => `- ${o}`).join('\n')}`
  return run.outputs?.length && text.length <= RENDER_MAX ? text : null
}
