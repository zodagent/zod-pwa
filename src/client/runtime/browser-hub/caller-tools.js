// A third-party caller's run (an MCP client reaching the hub through the step API, hub-host/steps.js). It may do everything the person can: it gets the same tools as the person's own
// window (settings, chats, library, schedules, wallpaper and theme, Zod's own tools), and the daemon's tools chosen by the decision model, and whatever tools it owns itself.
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
