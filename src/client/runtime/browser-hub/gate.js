// The gate: whether a tool call may go ahead. Settings, rules and the person decide; in Auto mode the decision model's doubt sends a change to the person.
import { describeCall, isRoutineTool, permissionFor, riskOf } from './agent-tools.js'
import { ruleFlag } from './decide.js'
import { secs } from './harness.js'

/**
 * @param {{ approve: (runId: string, mid: string, text: string) => Promise<boolean>, show: (...a: any[]) => void }} o
 * `approve` asks the person, `show` draws a row in the chat.
 */
export function createGate({ approve, show }) {
  /** Why the decision model doubts a change ('' when it is clearly fine): used in Auto mode, where nobody else looks at it. */
  async function doubt(st, call, args) {
    const t0 = Date.now()
    const g = await st.decider.gate(
      { name: call.name, args },
      st.gateState || { objective: '', history: [] },
      st.signal,
    )
    const ms = Date.now() - t0
    st.times.push({ kind: 'decision', ms })
    const said = g.verdict === 'ask' ? `asks you (${g.why})` : 'fine to run without asking'
    show(st, [`${call.name}: ${said}`, g.scores, secs(ms)].filter(Boolean).join(' · '), true, ms, { verb: 'Checked' })
    return g.verdict === 'ask' ? g.why : ''
  }

  /** { perm: allow | ask | deny, warn: what to warn the person about }. */
  async function permission(st, call, args) {
    const flagged = ruleFlag(call.name, args)
    let risk = call.name === 'routine_list' ? 'safe' : isRoutineTool(call.name) ? 'change' : riskOf(call.name, args)
    if (flagged && risk === 'safe') risk = 'change'
    if (st.settings.subAgent && risk === 'change')
      return { perm: 'deny', warn: 'a background agent only looks: say what you would change instead' }
    const perm = permissionFor(risk, st.settings)
    if (perm !== 'allow') return { perm, warn: flagged }
    if (st.settings.yolo) return { perm: 'allow', warn: '' } // runs on its own: no rule and no second check asks (they ask in Ask mode)
    if (flagged) return { perm: 'ask', warn: flagged }
    const warn = risk === 'change' && st.decider ? await doubt(st, call, args) : ''
    return warn ? { perm: 'ask', warn } : { perm: 'allow', warn: '' }
  }

  /**
   * Whether a call may go ahead: '' to go on, or the reason it may not (blocked in Settings, or the person said no). A call that touches secrets or can destroy
   * data always asks (rules, before any model). In Ask mode the decision model judges each change first and sends a doubtful one to the person.
   */
  async function gate(st, call, args) {
    const { perm, warn } = await permission(st, call, args)
    if (perm === 'deny') return warn || 'this kind of action is blocked in Settings > Chat and agent'
    if (perm === 'ask') {
      const ok = await approve(st.runId, st.mid, `Allow ${describeCall(call.name, args)}?${warn ? ` (${warn})` : ''}`)
      if (!ok) return st.signal.aborted ? 'the run was stopped' : 'the person did not allow it'
      st.approved ||= new Set()
      st.approved.add(call.id) // said yes to this very call: the tool does not ask again
    }
    return ''
  }

  return { gate }
}
