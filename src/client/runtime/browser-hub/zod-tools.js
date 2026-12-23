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

import { searchTools } from './decide.js'
import { STATUS_PARTS } from './status.js'

// every setting the chat may change, as one choice: the decision model picks one name
export const SETTINGS = {
  // light and dark are Zod's own themes, so they also drop a custom colour theme (which would otherwise keep its own colours whatever the mode says)
  'theme-dark': { appearance: 'dark', colorTheme: 'default' },
  'theme-light': { appearance: 'light', colorTheme: 'default' },
  'theme-auto': { appearance: 'auto', colorTheme: 'default' },
  'sound-on': { sound: true },
  'sound-off': { sound: false },
  'mode-ask': { yolo: false, planMode: false },
  'mode-auto': { yolo: true, planMode: false },
  'mode-plan': { yolo: false, planMode: true },
}
export const WRITE_STYLES = ['answer', 'summarise', 'draft', 'explain', 'translate']

export const ZOD_TOOLS = [
  fn(
    'tools_search',
    'Find the right tool among all of them (the daemon, connectors, Zod): say what you want to do. The tools it finds are offered for the next steps.',
    { query: { type: 'string', description: 'What to do, in a few words.' } },
    ['query'],
  ),
  fn(
    'zod_set',
    'Change one Zod setting: dark/light/auto, sound effects, or how the agent works (ask first, auto, plan). For any other look (a colour, "sea green", a mood) use theme_make.',
    {
      setting: { type: 'string', enum: Object.keys(SETTINGS) },
    },
    ['setting'],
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
/** Tools that only read. */
export const ZOD_SAFE = new Set([
  'zod_status',
  'memory_recall',
  'chats_search',
  'tools_search',
  'llm_write',
  'agent_list',
  'agent_result',
])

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
  const setting = async ({ setting }, ctx) => {
    const patch = SETTINGS[setting]
    if (!patch) return [false, `no setting "${setting}"`]
    await ctx.setSettings(patch)
    return [true, `set ${setting}`]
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
  const need = (what, fnName) => async (a, ctx) =>
    ctx[fnName] ? ctx[fnName](a) : [false, `${what} is not available here`]
  const table = {
    tools_search: search,
    zod_set: setting,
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
