// The tools a third-party caller's run may use (an MCP client reaching the hub through the step API, hub-host/steps.js). The person's Zod is not the caller's: no settings, no
// chats, no skills or agents, no memory, no schedules, no wallpaper or theme, and none of Zod's own tools (its tool search, plan checklist and writing tool: the caller's model is
// the writer, and it already has the daemon's tool list). What is left is the daemon's own tools, now chosen by the decision model, and whatever tools the caller owns.
import { openAiTools } from './agent-tools.js'

export const callerTools = (mcpTools) => openAiTools(mcpTools)

/** A caller's own tools as OpenAI tools (name, what it does, its arguments): the run offers them like any other. */
export function ownedOf(writer) {
  return (typeof writer?.ownedTools === 'function' ? writer.ownedTools() : []).map((t) => ({
    type: 'function',
    function: {
      name: String(t.name),
      description: String(t.description || '').slice(0, 900),
      parameters: t.parameters || { type: 'object', properties: {} },
    },
  }))
}

const clipText = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))

export const callerTitle = (caller, prompt) =>
  `${clipText(caller.client || 'MCP client', 24)}: ${clipText(String(prompt).replace(/\s+/g, ' '), 60)}`

/** One paragraph for the chat file: who asked, what the decision models did and what the client's model was asked. */
export function callerNote(caller, st) {
  const w = st.writer?.stats || { asks: 0, byKind: {} }
  const kinds = Object.entries(w.byKind)
    .map(([k, n]) => `${n} ${k}`)
    .join(', ')
  const steps = st.toolRuns.filter((t) => t.name !== 'decision')
  const decisions = st.times.filter((t) => t.kind === 'decision').length
  return `Done for ${caller.client || 'an MCP client'} (session ${caller.session}): ${steps.length} tool call${steps.length === 1 ? '' : 's'}${steps.length ? ` (${[...new Set(steps.map((t) => t.name))].join(', ')})` : ''}, ${decisions} decision-model request${decisions === 1 ? '' : 's'}; its own model was asked ${w.asks} time${w.asks === 1 ? '' : 's'}${kinds ? ` (${kinds})` : ''}.`
}
