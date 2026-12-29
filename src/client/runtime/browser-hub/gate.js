// The gate: whether a tool call may go ahead. Code and the person decide, never the small network (research/full-harness/MODEL_CONTROL_ARCHITECTURE.md §9). Each verdict is also noted as
// numbers (`gate` notes, joined to the run by outcomes.js), so a controller can learn which of its choices the authority let through and which it refused.
import { describeCall, isRoutineTool, permissionFor, riskOf } from './agent-tools.js'
import { ruleFlag } from './decide.js'
import { secs } from './harness.js'
import { hash } from './state-store.js'

/** What became of the call. */
export const VERDICT = { ran: 0, approved: 1, refused: 2, blocked: 3 }
/** Why: allowed by the setting, by Auto mode, or after the decision model's check; asked because a setting says so, a rule flagged it, or the decision model doubted it; refused by a setting or because a background agent only looks. */
export const CAUSE = { allowed: 0, auto: 1, cleared: 2, setting: 3, rule: 4, doubt: 5, denied: 6, lookOnly: 7 }

/**
 * @param {{ approve: (runId: string, mid: string, text: string) => Promise<boolean>, show: (...a: any[]) => void, note: (st: any, row: Record<string, number>) => void }} o
 * `approve` asks the person, `show` draws a row in the chat, `note` keeps the verdict as numbers.
 */
export function createGate({ approve, show, note }) {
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

  /** { perm: allow | ask | deny, warn: what to warn the person about, cause: why (CAUSE), risk }. */
  async function permission(st, call, args) {
    const flagged = ruleFlag(call.name, args)
    let risk = call.name === 'routine_list' ? 'safe' : isRoutineTool(call.name) ? 'change' : riskOf(call.name, args)
    if (flagged && risk === 'safe') risk = 'change'
    const say = (perm, warn, cause) => ({ perm, warn, cause, risk })
    if (st.settings.subAgent && risk === 'change')
      return say('deny', 'a background agent only looks: say what you would change instead', CAUSE.lookOnly)
    const perm = permissionFor(risk, st.settings)
    if (perm !== 'allow')
      return say(perm, flagged, perm === 'deny' ? CAUSE.denied : flagged ? CAUSE.rule : CAUSE.setting)
    if (st.settings.yolo) return say('allow', '', CAUSE.auto) // runs on its own: no rule and no second check asks (they ask in Ask mode)
    if (flagged) return say('ask', flagged, CAUSE.rule)
    const checked = risk === 'change' && st.decider
    const warn = checked ? await doubt(st, call, args) : ''
    return warn ? say('ask', warn, CAUSE.doubt) : say('allow', '', checked ? CAUSE.cleared : CAUSE.allowed)
  }

  /**
   * Whether a call may go ahead: '' to go on, or the reason it may not (blocked in Settings, or the person said no). A call that touches secrets or can destroy
   * data always asks (rules, before any model). In Auto mode the decision model judges each change first and sends a doubtful one to the person.
   */
  async function gate(st, call, args) {
    const { perm, warn, cause, risk } = await permission(st, call, args)
    const t0 = Date.now()
    const keep = (verdict) =>
      note(st, {
        tid: hash(call.name),
        risk: risk === 'safe' ? 0 : 1,
        verdict,
        cause,
        wait: verdict === VERDICT.approved || verdict === VERDICT.refused ? Date.now() - t0 : 0, // how long the person took
      })
    if (perm === 'deny') {
      keep(VERDICT.blocked)
      return warn || 'this kind of action is blocked in Settings > Chat and agent'
    }
    if (perm === 'ask') {
      const ok = await approve(st.runId, st.mid, `Allow ${describeCall(call.name, args)}?${warn ? ` (${warn})` : ''}`)
      keep(ok ? VERDICT.approved : VERDICT.refused)
      if (!ok) return st.signal.aborted ? 'the run was stopped' : 'the person did not allow it'
      st.approved ||= new Set()
      st.approved.add(call.id) // said yes to this very call: the tool does not ask again
      return ''
    }
    keep(VERDICT.ran)
    return ''
  }

  return { gate }
}
