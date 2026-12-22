// ── What `capability_do` asks: exactly what calling its target directly would ─────────────────────────────────────────────────────
// The harness asks about a tool by NAME before it runs. `capability_do` is one tool name in front of every capability, so its card
// must be the target's: Zod's own approval (tools.js), the reach tools' (extras.js, passed in because extras imports this), then each
// part's own hook. The user's setting for the target applies too (`ask` forces a question). No more permissive than a direct call.

import { clip } from '../../shared/text/clip.js'
import { approvalFor as coreApproval } from '../agent/core-tools.js'
import { policyOf } from '../agent/tool-policy.js'
import { registry } from './bridge.js'
import { mcpApproval } from './mcp.js'

/** The sentence for any tool call, whoever owns the tool, or '' when none is needed. `reach` is extras.js's extraApprovalFor. */
async function legacyApproval(name, args, reach) {
  const own = coreApproval(name, args) || (await reach(name, args))
  if (own) return own
  try {
    return (await mcpApproval(name, args)) || ''
  } catch {
    return '' // an MCP server has no say about this tool
  }
}

export function approvalSentence(cap, decision, set, said = '') {
  if (decision.do !== 'ask' || said) return said || ''
  if (cap.legacy && set !== 'ask' && !cap.alwaysAsk && decision.text === `use ${cap.tool || cap.id}`) return ''
  return decision.text || `use ${cap.tool || cap.id}`
}

const MAX_CARD_LINES = 12

/** Which of a plan's effects need a person, each with the sentence the card shows for it. */
export async function needingApproval(effects, reach, reg = registry) {
  const out = []
  for (const e of effects) {
    const cap = reg.get(e.id)
    if (!cap) continue
    const set = cap.override?.() || policyOf(e.tool)
    if (set === 'allow' && !cap.alwaysAsk) continue
    const said = approvalSentence(
      cap,
      reg.decide(cap, e.args, { override: set }),
      set,
      await legacyApproval(e.tool, e.args, reach),
    )
    if (said) out.push({ ...e, text: said })
  }
  return out
}

/** The card: what the script will do, one line each. Code is not shown (the model's message has it). */
export function effectCard(needing, total) {
  const lines = needing
    .slice(0, MAX_CARD_LINES)
    .map((e, i) => `${i + 1}. ${clip(e.text.split('\n')[0], 160)}${e.dependsOnPlan ? ' (depends on plan)' : ''}`)
  if (needing.length > MAX_CARD_LINES) lines.push(`… and ${needing.length - MAX_CARD_LINES} more`)
  const free = total - needing.length
  return `Run a script that will do ${needing.length} thing${needing.length === 1 ? '' : 's'} that need${needing.length === 1 ? 's' : ''} your OK${free > 0 ? ` (and ${free} more that need none)` : ''}:\n${lines.join('\n')}`
}
