// Utility functions for tool name handling
const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, ...(required.length ? { required } : {}) } },
})

// Removed Zod PWA tools: these are now handled by the daemon only.
// The daemon (zod-daemon) has all Zod PWA tool handlers implemented:
//   zod_settings, zod_status, notifications_manage, connectors_manage,
//   wallpaper_manage, theme_make, plan_update, update_manage, zod_open,
//   library_manage, models_list, chat_manage, tools_search, llm_write,
//   agent_spawn, agent_list, agent_result, memory_remember, memory_recall,
//   memory_forget, chats_search

// skill_use and agent_run are built per run (their choices are the skills and agents that exist)
const NAMES = new Set()

/** The two tools whose choices are the person's own skills and agents. */
export function libraryTools(skills, agents) {
  const out = []
  if (skills.length)
    out.push(
      fn(
        'skill_use',
        'Load one of the skills (a saved set of instructions) before writing: ' +
          skills
            .map((s) => `${s.name}: ${s.description}`)
            .join('; ')
            .slice(0, 600),
        { skill: { type: 'string', enum: skills.map((s) => s.name) } },
        ['skill'],
      ),
    )
  if (agents.length)
    out.push(
      fn(
        'agent_run',
        'Give a task to one of your agents (a role with its own instructions and tools) to work on in the background: ' +
          agents
            .map((a) => `${a.name}: ${a.description}`)
            .join('; ')
            .slice(0, 600),
        {
          agent: { type: 'string', enum: agents.map((a) => a.name) },
          task: { type: 'string', description: 'What it should find out or work out.' },
        },
      ),
    )
  return out
}
export const isZodTool = (name) => NAMES.has(name)
// Kept for backward compatibility but will always return false since NAMES is empty
const MAX_NOTE = 2000
