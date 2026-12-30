// The tools the chat can use when the daemon is paired: the daemon's own (your Chrome, your files, a terminal), and three for routines. Each tool has a
// risk, which decides whether it asks first (the Settings under "You and the agent": Ask / Auto / Plan, and what may run without asking).

// reading and looking: nothing changes
const SAFE = new Set([
  'browser_status',
  'browser_tabs',
  'browser_snapshot',
  'browser_find',
  'browser_screenshot',
  'browser_wait',
  'browser_wait_for',
  'browser_hover',
  'fs_list',
  'fs_stat',
  'fs_read',
  'shell_read',
  'shell_list',
  'routine_list',
  'zod_status',
  'web_fetch',
  'web_search',
  'memory_recall',
  'tools_search',
  'skill_use',
  'llm_write',
  'agent_list',
  'agent_result',
  'chats_search',
  'plan_update', // a list the person watches: it changes nothing else
])

/** The operations of Zod's own tools that only look: the one used when none is given, and the ones that change nothing. */
const LOOKING_OPS = {
  wallpaper_manage: { def: 'list', safe: ['list'] },
  notifications_manage: { def: 'list', safe: ['list'] },
  update_manage: { def: 'status', safe: ['status', 'check'] },
  connectors_manage: { def: 'list', safe: ['list'] },
}

/** 'safe' (looks only) or 'change' (acts, saves, runs, deletes). Looking at history and bookmarks is safe; changing them is not. */
export function riskOf(name, args = {}) {
  if (SAFE.has(name)) return 'safe'
  // Zod's own tools look or change by what they are asked: reading settings, listing chats and skills, and opening a page change nothing
  if (name === 'zod_open' || name === 'models_list') return 'safe'
  const looks = LOOKING_OPS[name]
  if (looks?.safe.includes(String(args.op || looks.def))) return 'safe'
  if (
    ['zod_settings', 'chat_manage', 'library_manage'].includes(name) &&
    ['get', 'list'].includes(String(args.op || (name === 'zod_settings' ? 'get' : 'list')))
  )
    return 'safe'
  if (name === 'library_manage' && args.op === 'get') return 'safe'
  if (
    (name === 'browser_history' ||
      name === 'browser_bookmarks' ||
      name === 'browser_downloads' ||
      name === 'browser_recently_closed' ||
      name === 'browser_windows' ||
      name === 'browser_tab_groups') &&
    ['list', 'search', 'recent', 'tree'].includes(String(args.op || ''))
  )
    return 'safe'
  return 'change'
}

/** The daemon's own doors to the hub (the step API): offering them to the hub's loop would let it start itself. */
const HUB_DOORS = /^zod_(start|next|stop|listen)$/

/** MCP tools -> OpenAI "functions". */
export function openAiTools(mcpTools) {
  return mcpTools
    .filter((t) => !HUB_DOORS.test(t.name))
    .map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: String(t.description || '').slice(0, 900),
        parameters: t.inputSchema || { type: 'object', properties: {} },
      },
    }))
}

export const ROUTINE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'routine_save',
      description:
        'Save a routine: one JavaScript function the daemon runs on a schedule, even when this page is closed. It receives `input` and can use the tools as zod.<group>.<name>(args), for example zod.browser.tabs(), zod.fs.read({ path }), zod.shell.run({ command }). Whatever it returns is its result. Replaces a routine with the same id.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'lowercase letters, digits, - and _ (up to 64)' },
          when: {
            type: 'string',
            description:
              'when it runs: "weekdays 09:00", "daily 08:00", "mon,wed 18:30", "every 15 min", "monthly on the 1st at 08:00", "once 2026-12-01 09:00" or "by hand"',
          },
          what: { type: 'string', description: 'one short line: what it does' },
          script: {
            type: 'string',
            description:
              'the function, for example: async (input) => { const tabs = await zod.browser.tabs(); return tabs.length }',
          },
        },
        required: ['id', 'when', 'what', 'script'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'routine_list',
      description: 'The saved routines: id, when, what, on or off, and how the last run went.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'routine_run',
      description: 'Run a saved routine now and wait for its result.',
      parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  },
]

const idOnly = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
ROUTINE_TOOLS.push(
  {
    type: 'function',
    function: {
      name: 'routine_toggle',
      description: 'Turn a saved routine on or off (it keeps its schedule while off).',
      parameters: idOnly,
    },
  },
  {
    type: 'function',
    function: {
      name: 'routine_remove',
      description: 'Delete a saved routine, and its schedule on the daemon.',
      parameters: idOnly,
    },
  },
)

export const isRoutineTool = (name) => name.startsWith('routine_')

const OWN_OPS = /^(zod_settings|chat_manage|notifications_manage|update_manage|connectors_manage|library_manage)$/

/** How a call reads when asking permission: "shell_run: ls -la" in the person's words. */
export function describeCall(name, args = {}) {
  const pick = args.command || args.url || args.path || args.query || args.text || args.code || args.id || args.op || ''
  let shown = typeof pick === 'string' ? pick : JSON.stringify(pick)
  // Zod's own tools say what they change, not just the verb: "set appearance dark", "clear all", "move ~/Downloads" (never a connector's env: it holds tokens)
  if (OWN_OPS.test(name) && args.op) {
    const parts = [
      args.op === 'clear' ? 'clear all' : args.op,
      args.key,
      args.value,
      args.title,
      args.folder,
      args.name,
      args.id,
    ]
    shown = parts.filter((x) => typeof x === 'string' || typeof x === 'number').join(' ')
  }
  return `${name.replace(/_/g, ' ')}${shown ? `: ${shown.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`
}

/** What a mode lets a tool do: 'allow' | 'ask' | 'deny'. Auto skips asking; Plan offers no tools at all (the caller does not ask). */
export function permissionFor(risk, settings) {
  if (settings.yolo) return 'allow'
  const key = risk === 'safe' ? settings.permSafe || 'allow' : settings.permAsk || 'ask'
  return ['allow', 'ask', 'deny'].includes(key) ? key : 'ask'
}
