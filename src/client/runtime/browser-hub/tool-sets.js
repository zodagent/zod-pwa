// Which tools a role or a background agent may not use, and what to say when a browser tool fails because Chrome is not connected.

/** An agent role works with only the tools its file lists, plus these of Zod's own that only read. */
export const ROLE_KEEPS = new Set([
  'zod_status',
  'memory_recall',
  'chats_search',
  'tools_search',
  'llm_write',
  'skill_use',
])

/** A background agent only looks: everything that changes Zod or what it remembers is out. */
export const SUB_BLOCKED = new Set([
  'agent_spawn',
  'zod_settings',
  'chat_manage',
  'library_manage',
  'theme_make',
  'wallpaper_manage',
  'notifications_manage',
  'update_manage',
  'memory_remember',
  'memory_forget',
])

const EXT_LINK = 'https://www.zodagent.com/resources/download'

/** A browser tool that failed because Chrome is not connected: its words, plus what to tell the person (the model passes it on). */
export function withExtensionHelp(name, r) {
  if (!name.startsWith('browser_') || r.ok || !/not connected/i.test(r.text || '')) return r.text
  return `${r.text}\nTell the person to install the Zod Chrome extension and keep Chrome open: [Install the extension](${EXT_LINK}).`
}
