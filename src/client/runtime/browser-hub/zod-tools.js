// Zod's own tools: they work in the browser alone, without the daemon. The decision model can pick them like any other tool.
//   memory_remember / memory_recall / memory_forget   small notes kept as files (memory/<name>.md) that later chats can look up
//   chats_search                                      look through the person's earlier chats
// Each has a short purpose and a risk ('safe' reads, 'change' writes) so the harness can offer, shortlist and gate it.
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

import { planTool } from '../../../shared/plan-list.js'
import { SETTING_KEYS } from '../../../shared/settings-keys.js'
import { searchTools } from './decide.js'
import { STATUS_PARTS } from './status.js'

const WRITE_STYLES = ['answer', 'summarise', 'draft', 'explain', 'translate']

export const ZOD_TOOLS = [
  fn(
    'tools_search',
    'Find the right tool among all of them (the daemon, connectors, Zod): say what you want to do. The tools it finds are offered for the next steps.',
    { query: { type: 'string', description: 'What to do, in a few words.' } },
    ['query'],
  ),
  fn(
    'zod_settings',
    'Read or change a Zod setting by name: op get (all of them, or one key; a setting nobody has set shows its default), set (key and value) or reset (key: back to its default: only when the person asks for the default). To undo a change, set the value it had: set and reset both say what it was. Look (dark/light/auto), sound, wallpaper, language, code font, the folder it works in, the backup folder, the models, and how the agent works (planMode, yolo = Auto, permissions). For a colour such as "sea green" use theme_make.',
    {
      op: { type: 'string', enum: ['get', 'set', 'reset'] },
      key: { type: 'string', enum: Object.keys(SETTING_KEYS) },
      value: {
        type: 'string',
        description:
          'Required for set, as text: on or off, a word from the list get shows (such as dark), a number or short text.',
      },
    },
    ['op'],
  ),
  fn(
    'chat_manage',
    'Manage chats: list them, make a new one (with a task to start it on, and a folder), rename, move to a folder, compact (summarise the older part) or delete one by its id.',
    {
      op: { type: 'string', enum: ['list', 'new', 'rename', 'move', 'compact', 'delete'] },
      id: { type: 'string', description: 'The chat id from list. Leave it out for the chat you are in.' },
      title: { type: 'string' },
      folder: { type: 'string', description: 'A folder path (~/Downloads works); empty for none.' },
      task: { type: 'string', description: 'For new: what the new chat should start doing.' },
      open: { type: 'boolean', description: 'For new: show the new chat in the window (on by default with a task).' },
    },
    ['op'],
  ),
  fn(
    'library_manage',
    'Make, change or remove the skills (saved instructions) and agents (a role with its own instructions and tools) the person can @-mention: op list, get, save or remove.',
    {
      op: { type: 'string', enum: ['list', 'get', 'save', 'remove'] },
      kind: { type: 'string', enum: ['skill', 'agent'] },
      name: { type: 'string', description: 'lowercase letters, digits, - and _' },
      description: { type: 'string', description: 'One line: what it is for.' },
      tools: {
        type: 'string',
        description: 'For an agent: the tool names it may use, comma separated; empty for none.',
      },
      body: { type: 'string', description: 'The instructions.' },
    },
    ['op'],
  ),
  fn(
    'models_list',
    'The models the linked provider offers (its own list), optionally filtered by a word such as "claude" or "free". Use it to answer "what models can I use".',
    { query: { type: 'string' } },
  ),
  fn(
    'wallpaper_manage',
    'Wallpapers: op list (optionally a word such as "forest" or "blue", and how many) gives pictures from the library to choose from; op set (with the address of one) puts it on.',
    {
      op: { type: 'string', enum: ['list', 'set'] },
      query: { type: 'string' },
      count: { type: 'number' },
      url: { type: 'string' },
    },
    ['op'],
  ),
  fn(
    'notifications_manage',
    'The notifications bell: op list (all or only unread, newest first, with ids), read (one id), readAll, dismiss (one id) or clear (everything). The same as the buttons on the Notifications card.',
    {
      op: { type: 'string', enum: ['list', 'read', 'readAll', 'dismiss', 'clear'] },
      id: { type: 'string', description: 'The id from list, for read and dismiss.' },
      unread: { type: 'boolean', description: 'For list: only the unread ones.' },
      limit: { type: 'number' },
    },
    ['op'],
  ),
  fn(
    'connectors_manage',
    'Connectors (other MCP servers such as GitHub, run by the daemon): op list (what is connected and what is on offer, with ids), connect (an id from the catalog, or a new one with name, command, args) or disconnect. A token is a secret: if a server needs one, ask the person to enter it on the Connectors page, never to paste it in the chat, and never write it into env yourself unless they gave it.',
    {
      op: { type: 'string', enum: ['list', 'connect', 'disconnect'] },
      id: { type: 'string', description: 'The connector id from list.' },
      name: { type: 'string', description: 'For a new one: its name.' },
      command: { type: 'string', description: 'For a new one: the command that starts the server, such as npx.' },
      args: { type: 'string', description: 'For a new one: its arguments, space separated.' },
      env: { type: 'object', description: 'For a new one: environment values it needs (secrets).' },
    },
    ['op'],
  ),
  fn(
    'plan_update',
    'The checklist of this job, shown to the person while you work and kept in the reply: op set (steps: the whole list, one short sentence each; the first becomes the one in progress), done (step: its number from 1; the next one starts), add (text) or skip (step). Use it for any job of three or more steps: set it first, mark each step done before the next, and keep it true.',
    {
      op: { type: 'string', enum: ['set', 'done', 'add', 'skip'] },
      steps: { type: 'string', description: 'For set: the steps, one per line.' },
      step: { type: 'number', description: 'For done and skip: the number of the step, from 1.' },
      text: { type: 'string', description: 'For add: the new step.' },
    },
    ['op'],
  ),
  fn(
    'update_manage',
    'Updates to Zod itself: op status (the version running and whether a newer one is out), check (ask again) or apply (install it: the person is asked first, and the page reloads).',
    { op: { type: 'string', enum: ['status', 'check', 'apply'] } },
  ),
  fn(
    'zod_open',
    'Show the person a place in the window: a page (Settings, Routines, Connectors, Usage, Wallpaper), a search, or a chat by id.',
    {
      page: { type: 'string' },
      search: { type: 'string' },
      chat: { type: 'string', description: 'A chat id; the chat just made if left out.' },
    },
  ),
  fn(
    'theme_make',
    'Make a new colour theme from a few words (a colour, a mood, a place: "sea green", "sunset") and switch it on. The decision model picks the colours.',
    { phrase: { type: 'string', description: 'The look, in a few words.' } },
    ['phrase'],
  ),
  fn(
    'llm_write',
    'Have the chat model write text from the request and what the steps returned, as a step of its own (a summary of a page, a draft to save, a translation) before going on.',
    { style: { type: 'string', enum: WRITE_STYLES } },
    ['style'],
  ),
  fn(
    'agent_spawn',
    'Start a background agent on a task and carry on. It only looks (reads, searches, browses) and never changes anything; its answer is read later with agent_result.',
    { task: { type: 'string', description: 'What it should find out or work out.' } },
    ['task'],
  ),
  fn('agent_list', 'The background agents: what each is doing and whether it has finished.', {}),
  fn(
    'agent_result',
    'What a finished background agent found (or that it is still working).',
    { id: { type: 'string' } },
    ['id'],
  ),
  fn(
    'zod_status',
    "How Zod stands right now: the app and its mode, the linked chat and decision models, whether the daemon is running and paired, whether Chrome's extension is connected, every routine (on, running now, last run), the connectors, and the notes kept. Use it before saying something is or is not working.",
    { part: { type: 'string', enum: STATUS_PARTS, description: 'One part, or all (the default).' } },
  ),
  fn(
    'memory_remember',
    'Keep a short note for later chats: a preference, a fact about the person, a decision. name is a short title.',
    { name: { type: 'string' }, note: { type: 'string', description: 'The note itself, a few sentences at most.' } },
    ['name', 'note'],
  ),
  fn(
    'memory_recall',
    'Look up the notes kept earlier. With a query: the notes whose title or words match; without: the list of titles.',
    { query: { type: 'string' } },
  ),
  fn('memory_forget', 'Delete one kept note by its name.', { name: { type: 'string' } }, ['name']),
  fn(
    'chats_search',
    "Search the person's earlier chats for a word or phrase; returns the chat titles with the matching line.",
    { query: { type: 'string' } },
    ['query'],
  ),
]
// skill_use and agent_run are built per run (their choices are the skills and agents that exist): see toolsFor
const NAMES = new Set([...ZOD_TOOLS.map((t) => t.function.name), 'skill_use', 'agent_run'])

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
        ['agent', 'task'],
      ),
    )
  return out
}
export const isZodTool = (name) => NAMES.has(name)
const MAX_NOTE = 2000

/** @param {{ files: any, status?: (part?: string) => Promise<object> }} o */
export function createZodTools({ files, status = async (_part) => ({}) }) {
  async function remember({ name, note }) {
    const id = slug(name)
    if (!id || !String(note || '').trim()) return [false, 'a name and a note are needed']
    await files.write(`memory/${id}.md`, `# ${String(name).slice(0, 120)}\n\n${String(note).slice(0, MAX_NOTE)}\n`)
    return [true, `kept as "${id}"`]
  }
  async function recall({ query }) {
    const entries = (await files.list('memory')).filter((e) => !e.dir && e.name.endsWith('.md'))
    const q = String(query || '')
      .trim()
      .toLowerCase()
    const out = []
    for (const e of entries) {
      const text = (await files.read(`memory/${e.name}`)) || ''
      if (!q || e.name.includes(slug(q)) || text.toLowerCase().includes(q)) out.push(text.trim())
    }
    if (!entries.length) return [true, 'nothing has been kept yet']
    return [true, out.length ? out.join('\n\n---\n\n').slice(0, 8000) : 'no kept note matches that']
  }
  async function forget({ name }) {
    const id = slug(name)
    if (!id || (await files.read(`memory/${id}.md`)) === null) return [false, `no note called "${name}"`]
    await files.remove(`memory/${id}.md`)
    return [true, `forgot "${id}"`]
  }
  async function searchChats({ query }) {
    const q = String(query || '')
      .trim()
      .toLowerCase()
    if (!q) return [false, 'a query is needed']
    const hits = []
    for (const e of (await files.list('chats')).filter((x) => !x.dir && x.name.endsWith('.md'))) {
      const text = (await files.read(`chats/${e.name}`)) || ''
      const line = text.split('\n').find((l) => l.toLowerCase().includes(q))
      if (line) hits.push(`${text.split('\n')[0].replace(/^#\s*/, '') || e.name}: ${line.trim().slice(0, 200)}`)
      if (hits.length >= 10) break
    }
    return [true, hits.length ? hits.join('\n') : 'no earlier chat mentions that']
  }
  const zodStatus = async ({ part }) => [true, JSON.stringify(await status(part || 'all'), null, 1)]
  const search = async ({ query }, ctx) => {
    const found = searchTools(ctx.tools || [], query, 8)
    if (!found.length) return [true, 'no tool matches that: say it differently']
    if (ctx.st) ctx.st.pinned = [...new Set([...(ctx.st.pinned || []), ...found.map((t) => t.function.name)])] // offered from the next step on
    return [true, found.map((t) => `${t.function.name}: ${t.function.description}`).join('\n')]
  }
  const makeTheme = async ({ phrase }, ctx) => {
    const q = String(phrase || '')
      .trim()
      .slice(0, 120)
    if (!q) return [false, 'say the look in a few words']
    if (!ctx.ui) return [false, 'themes are made in the window, and no window is open']
    ctx.ui('make_theme', { phrase: q })
    return [
      true,
      `asked the window to make a "${q}" theme (it needs the decision model; the window says if it could not)`,
    ]
  }
  const viaSelf = (name) => async (a, ctx) =>
    ctx.self?.[name] ? ctx.self[name](a, ctx) : [false, 'this is not available here']
  const need = (what, fnName) => async (a, ctx) =>
    ctx[fnName] ? ctx[fnName](a) : [false, `${what} is not available here`]
  const table = {
    tools_search: search,
    zod_settings: viaSelf('zod_settings'),
    chat_manage: viaSelf('chat_manage'),
    library_manage: viaSelf('library_manage'),
    zod_open: viaSelf('zod_open'),
    models_list: viaSelf('models_list'),
    wallpaper_manage: viaSelf('wallpaper_manage'),
    notifications_manage: viaSelf('notifications_manage'),
    update_manage: viaSelf('update_manage'),
    connectors_manage: viaSelf('connectors_manage'),
    plan_update: async (a, ctx) => planTool(a, ctx),
    theme_make: makeTheme,
    llm_write: need('writing', 'write'),
    agent_spawn: need('background agents', 'spawn'),
    agent_list: need('background agents', 'agents'),
    agent_result: need('background agents', 'agentResult'),
    skill_use: need('skills', 'skill'),
    agent_run: need('agents', 'runAgent'),
    zod_status: zodStatus,
    memory_remember: remember,
    memory_recall: recall,
    memory_forget: forget,
    chats_search: searchChats,
  }
  return async (name, args, ctx = {}) => table[name](args || {}, ctx)
}
