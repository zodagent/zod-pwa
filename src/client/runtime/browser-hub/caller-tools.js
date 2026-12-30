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
