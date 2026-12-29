// Zod System 3 steering: what the small network may do with its other step actions (retry, wait, switch, escalate) when the person turns on `modelRunsSteps`,
// beside ending a run or handing a step to the chat model (policy-host.js). The network chooses; the ORDER is checked here, in code, before it is carried out. An action
// whose precondition is not met is the same as "continue": the decision model's choice stands. The gate, the approvals and the budget are not touched: a retry is an
// ordinary call that passes the gate again, and a wait or a switch counts as a step of the run's budget.
import { riskOf } from './agent-tools.js'
import { sleep } from './clock.js'

export const MAX_RETRIES = 2 // retries the network may order in one run
export const MAX_WAITS = 3 // waits it may order in one run
export const WAIT_MS = 2000 // one wait
const LIMIT_WINDOW_MS = 60_000 // a provider slow-down counts for this long (policy-state.js uses the same window)

const slowed = (run, now) => (run.st?.limits || []).some((t) => now - t < LIMIT_WINDOW_MS)

/** The last tool call of the run, when its result failed: { name, args }; null when the last step worked or cannot be read back. */
function failedCall(run) {
  if (!run.last || run.last.ok) return null
  const msgs = run.messages || []
  for (let i = msgs.length - 1; i >= 0; i--) {
    const c = msgs[i].tool_calls?.at(-1)
    if (!c) continue
    try {
      return { name: c.function.name, args: JSON.parse(c.function.arguments || '{}') || {} }
    } catch {
      return null
    }
  }
  return null
}

/**
 * What the network's step action `act` becomes, or null (carry on with the decision model's choice). { ctl, out, said }: `ctl` is the code written in the note, `out` the
 * decision the harness acts on, `said` the line the chat shows.
 */
export function steerOf(run, act, now = Date.now()) {
  run.steer ||= { retries: 0, waits: 0, switched: false }
  const st = run.steer
  if (act === 'escalate')
    return {
      ctl: 6,
      said: 'took over: escalated this step to the chat model',
      out: { op: 'defer', why: 'the model asked for a stronger model', candidates: [] },
    }
  if (act === 'retry') {
    const c = failedCall(run)
    const known = c && (run.tools || []).some((t) => t.function.name === c.name)
    // only a call that merely looks is run again on the model's word: a failed change is for the decision model and the person
    if (!known || st.retries >= MAX_RETRIES || riskOf(c.name, c.args) !== 'safe') return null
    st.retries++
    return {
      ctl: 3,
      said: `took over: tries ${c.name} again`,
      out: { op: 'call', name: c.name, args: c.args, why: 'the model chose to try the failed step again' },
    }
  }
  if (act === 'wait') {
    if (st.waits >= MAX_WAITS || !slowed(run, now)) return null
    return {
      ctl: 4,
      said: 'took over: waits for the provider',
      out: { op: 'wait', ms: globalThis.__zodWaitMs ?? WAIT_MS, why: 'the provider slowed down' }, // the lab seam shortens it for a simulated game
    }
  }
  if (act === 'switch') {
    const spare = String(run.st?.settings?.llmFallbackModel || '').trim()
    if (st.switched || !spare || spare === run.provider?.model || !slowed(run, now)) return null
    return {
      ctl: 5,
      said: `took over: switches to ${spare}`,
      out: { op: 'switch', model: spare, why: 'the provider slowed down' },
    }
  }
  return null
}

/** A wait or a switch the network ordered: done here, then the loop decides again. */
export async function steerStep(run, d, show) {
  const { st } = run
  if (d.op === 'wait') {
    run.steer.waits++
    show(st, `Waiting ${d.ms / 1000} s (${d.why})`, true, d.ms, { verb: 'Waited', local: true })
    await sleep(d.ms)
    if (st.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    return {}
  }
  run.steer.switched = true
  run.provider = { ...run.provider, model: d.model }
  show(st, `Switched to ${d.model} for the rest of this run (${d.why})`, true, 0, { verb: 'Switched', local: true })
  return {}
}
