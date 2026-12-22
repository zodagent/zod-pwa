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

import { STATUS_PARTS } from './status.js'

export const ZOD_TOOLS = [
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
const NAMES = new Set(ZOD_TOOLS.map((t) => t.function.name))
export const isZodTool = (name) => NAMES.has(name)
/** Tools that only read. */
export const ZOD_SAFE = new Set(['zod_status', 'memory_recall', 'chats_search'])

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
  const table = {
    zod_status: zodStatus,
    memory_remember: remember,
    memory_recall: recall,
    memory_forget: forget,
    chats_search: searchChats,
  }
  /** Runs one tool: [ok, words]. */
  return async (name, args) => table[name](args || {})
}
