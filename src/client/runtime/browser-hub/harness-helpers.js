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

const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))

/** The chat as plain text, so a provider that rejects tool calls without a tool list still takes it when words are asked for. */
export function flatten(messages) {
  return messages.map((m) => {
    if (m.role === 'tool') return { role: 'user', content: `[a tool returned]\n${m.content}` }
    if (m.tool_calls)
      return {
        role: 'assistant',
        content:
          `${m.content || ''}[called ${m.tool_calls.map((c) => `${c.function.name} ${clip(c.function.arguments, 200)}`).join('; ')}]`.trim(),
      }
    return m
  })
}

/** How many times in a row the last step's gist repeats at the end of the history. */
export function sameRun(history) {
  let n = 0
  for (let i = history.length - 1; i >= 0 && history[i].gist === history.at(-1).gist; i--) n++
  return n
}

/** The tools the decision model chooses among: not the checklist (the chat model's own aid, chosen again and again at a chat request each time), and one tool search a run (asked again and again, it never got to a tool). */
export const decisionChoices = (tools, mine) => {
  const searched = mine.some((h) => String(h.gist).startsWith('tools_search'))
  return tools.filter((t) => t.function.name !== 'plan_update' && !(searched && t.function.name === 'tools_search'))
}
