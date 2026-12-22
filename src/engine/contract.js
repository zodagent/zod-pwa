// ── The decision contract: what a policy may ask the engine to do ───────────────────────────────────────────────────
// The policy — T0 rules first, then the decision model (T1) — looks at a StateView and returns ONE Decision.
// The engine validates it, puts it through the gate, runs it, and observes the result. The set of verbs is closed: new abilities arrive as
// capabilities, not as new verbs. No verb grants permission: approval is the gate's, never a decision's.
const OPS = Object.freeze([
  'observe',
  'retrieve',
  'act',
  'construct',
  'generate',
  'evaluate',
  'learn',
  'compress',
  'ask',
  'finish',
])
const FINISH_STATUS = Object.freeze(['done', 'blocked', 'needs_person'])
const GENERATE_ROLES = Object.freeze(['author', 'answer', 'summarise', 'see', 'reason'])

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const fail = (error) => ({ ok: false, error })

/**
 * Check a decision against the contract. `capabilities` (a Set or array of ids) restricts what `act` may name: an id outside it is refused.
 * Returns { ok: true, decision } with defaults filled in, or { ok: false, error } (the caller escalates; it never guesses).
 */
export function validateDecision(raw, { capabilities = null } = {}) {
  if (!isObj(raw)) return fail('a decision must be an object')
  if (!OPS.includes(raw.op)) return fail(`unknown operation "${String(raw.op).slice(0, 40)}"`)
  const confidence = raw.confidence === undefined ? 1 : Number(raw.confidence)
  if (!(confidence >= 0 && confidence <= 1)) return fail('confidence must be between 0 and 1')
  const decision = { ...raw, confidence, why: String(raw.why || '').slice(0, 200) }
  const allowed = capabilities ? new Set(capabilities) : null
  switch (raw.op) {
    case 'act': {
      const calls = Array.isArray(raw.calls)
        ? raw.calls
        : raw.capability
          ? [{ capability: raw.capability, args: raw.args }]
          : []
      if (!calls.length) return fail('act needs at least one call')
      if (calls.length > 16) return fail('act carries at most 16 calls')
      decision.calls = []
      for (const c of calls) {
        if (!isObj(c) || typeof c.capability !== 'string' || !c.capability)
          return fail('a call needs a capability name')
        if (allowed && !allowed.has(c.capability)) return fail(`"${c.capability}" is not an available capability`)
        const args = c.args === undefined ? {} : c.args
        if (!isObj(args)) return fail('call arguments must be an object')
        decision.calls.push({
          id: c.id ? String(c.id) : '',
          capability: c.capability,
          args,
        })
      }
      delete decision.capability
      delete decision.args
      break
    }
    case 'finish':
      if (!FINISH_STATUS.includes(raw.status || 'done'))
        return fail('finish status must be done, blocked or needs_person')
      decision.status = raw.status || 'done'
      decision.say = String(raw.say || '')
      break
    case 'ask':
      if (typeof raw.text !== 'string' || !raw.text.trim()) return fail('ask needs a question')
      break
    case 'generate':
      if (!GENERATE_ROLES.includes(raw.role)) return fail('generate needs a role: author, answer, summarise or see')
      break
    case 'construct':
      if (!['program', 'args'].includes(raw.kind)) return fail('construct needs a kind: program or args')
      if (typeof raw.for !== 'string' || !raw.for) return fail('construct needs the capability it is for')
      if (allowed && !allowed.has(raw.for)) return fail(`"${raw.for}" is not an available capability`)
      break
    case 'retrieve':
      if (typeof raw.query !== 'string' || !raw.query.trim()) return fail('retrieve needs a query')
      break
    case 'observe':
      if (typeof raw.capability !== 'string' || !raw.capability) return fail('observe needs a capability')
      if (allowed && !allowed.has(raw.capability)) return fail(`"${raw.capability}" is not an available capability`)
      break
    case 'learn':
      if (typeof raw.note !== 'string' || !raw.note.trim()) return fail('learn needs a note')
      break
    default:
  }
  return { ok: true, decision }
}
