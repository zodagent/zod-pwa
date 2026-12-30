// The tools a third-party caller's run may use (an MCP client reaching the hub through the step API, hub-host/steps.js). The person's Zod is not the caller's: no settings, no
// chats, no skills or agents, no memory, no schedules, no wallpaper or theme. What is left is the daemon's own tools (the same ones the client could call itself, now chosen by the
// decision model), the tool search, the plan checklist, the writing tool, and whatever tools the caller owns.
import { openAiTools } from './agent-tools.js'
import { ZOD_TOOLS } from './zod-tools.js'

/** Zod's own tools a caller may have: they touch nothing of the person's. */
export const CALLER_ZOD = new Set(['tools_search', 'plan_update', 'llm_write'])
export function callerTools(mcpTools) {
  const own = ZOD_TOOLS.filter((t) => CALLER_ZOD.has(t.function.name))
  return [...openAiTools(mcpTools), ...own]
}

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
