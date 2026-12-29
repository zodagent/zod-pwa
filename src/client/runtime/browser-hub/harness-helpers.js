// Small pure helpers of the decision harness, kept apart so harness.js stays within its size limit.
import { riskOf } from './agent-tools.js'

/** Whether a tool only looks and needs no arguments, so it may run beside another. */
export const readsOnly = (tools) => (name) => {
  const t = tools.find((x) => x.function.name === name)
  return !!t && riskOf(name) === 'safe' && !(t.function.parameters?.required || []).length
}

/** What the steps of this turn returned, to put under the brief of a report: the claim "done" comes with its evidence. */
export const withEvidence = (brief, steps) =>
  steps.length
    ? `${brief}\nWhat the steps returned (use it, do not invent more, and do not quote tool names):\n${steps.map((h) => `- ${h.gist}`).join('\n')}`
    : brief

/** The recent conversation before the latest request, so a follow-up ("yes, that one") has what it refers to. */
export const conversationOf = (messages) => {
  const talk = messages.filter(
    (m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim(),
  )
  return talk.slice(0, -1).map((m) => ({ role: m.role, text: m.content }))
}
