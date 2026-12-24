// Skills, agents and the files of the work folder: what the person can point at with @ in the message box, and what the decision model can pick as a step.
//   skills/<name>.md   instructions to follow (frontmatter: name, description); loaded into the chat when mentioned or chosen
//   agents/<name>.md   a role (frontmatter: name, description, tools); a mentioned agent answers in that role, with only those tools
// They are plain files in the browser's store, so they are in backups and the person can change them. A few are written the first time.
import { fuzzy } from '../../../shared/fuzzy.js'

const SKILLS = {
  summarize: [
    'Summarise material: what it is, the key points, what to do next.',
    'Summarise the material in a few lines: what it is, the key points, and what to do next. No filler, no preamble.',
  ],
  'code-review': [
    'Review code like a careful colleague.',
    'Review the code like a careful colleague: real bugs first, then risks, then style. Quote the line you mean. Say what is good in one line at the end.',
  ],
  'explain-simply': [
    'Explain something for a smart beginner.',
    'Explain it for a smart beginner: short sentences, plain words, one concrete example, no jargon without a definition.',
  ],
  plan: [
    'Turn a goal into steps.',
    'Turn the goal into a short numbered plan: each step small enough to do in one sitting, in order, with what you need before it starts.',
  ],
}
const AGENTS = {
  researcher: [
    'Finds sources and reports what they say.',
    'web_search, web_fetch, memory_recall',
    'You are a careful researcher. Search, read the pages that matter, and report what they say with the address of each source. Say plainly what you could not confirm.',
  ],
  reviewer: [
    'Reads files and finds problems.',
    'fs_read, fs_list',
    'You are a reviewer. Read the files you are pointed at and list the problems you find, worst first, quoting the line. Do not suggest changes you cannot justify.',
  ],
  planner: [
    'Plans work and asks what is missing.',
    '',
    'You are a planner. Turn the request into a short plan, say what is missing before it can start, and ask for exactly that. Do not use tools.',
  ],
}
const SKIP = /(^|\/)(node_modules|\.git|dist|build|\.cache|\.next|target|vendor|__pycache__)(\/|$)/
const MAX_FILE = 20000

function parse(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(String(text || ''))
  const head = {}
  for (const line of (m ? m[1] : '').split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) head[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return { head, body: (m ? m[2] : String(text || '')).trim() }
}
const write = (kind, name, description, extra, body) =>
  `---\nname: ${name}\ndescription: ${description}\n${kind === 'agents' ? `tools: ${extra}\n` : ''}---\n${body}\n`

export function createLibrary({ files, link, getSettings }) {
  const cache = { folder: '', at: 0, list: [] }

  async function seed() {
    if ((await files.list('skills')).length || (await files.list('agents')).length) return
    for (const [n, [d, b]] of Object.entries(SKILLS)) await files.write(`skills/${n}.md`, write('skills', n, d, '', b))
    for (const [n, [d, t, b]] of Object.entries(AGENTS))
      await files.write(`agents/${n}.md`, write('agents', n, d, t, b))
  }

  /** [{ name, description, tools: [], body }] for 'skills' or 'agents'. */
  async function all(kind) {
    await seed()
    const out = []
    for (const e of await files.list(kind)) {
      if (e.dir || !e.name.endsWith('.md')) continue
      const { head, body } = parse(await files.read(`${kind}/${e.name}`))
      out.push({
        name: head.name || e.name.slice(0, -3),
        description: head.description || '',
        tools: String(head.tools || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        body,
      })
    }
    return out
  }

  /** The files of the work folder (relative paths), from the daemon, kept for a minute. */
  async function folderFiles(given) {
    const folder = String(given ?? getSettings().workFolder ?? '').trim()
    if (!folder || !link.paired()) return []
    if (cache.folder === folder && Date.now() - cache.at < 60000) return cache.list
    const r = await link.call('fs_list', { path: folder, depth: 4 })
    let list = []
    try {
      const base = String(JSON.parse(r.text).path || folder).replace(/[\\/]+$/, '')
      list = (JSON.parse(r.text).entries || [])
        .filter((e) => e.type === 'file')
        .map((e) =>
          String(e.path)
            .slice(base.length + 1)
            .replace(/\\/g, '/'),
        )
        .filter((p) => p && !SKIP.test(p))
    } catch {}
    Object.assign(cache, { folder, at: Date.now(), list })
    return list
  }

  /** What @ offers for what is typed: skills and agents by name and description, files by path, best first. */
  async function mentions(q, folder) {
    const [skills, agents, fl] = await Promise.all([all('skills'), all('agents'), folderFiles(folder)])
    const named = [
      ...skills.map((s) => ({ kind: 'skill', name: s.name, hint: s.description })),
      ...agents.map((a) => ({ kind: 'agent', name: a.name, hint: a.description })),
    ]
    const top = fuzzy(q, named, (x) => `${x.name} ${x.hint}`, 5)
    const f = fuzzy(q, fl, (x) => x, 8).map((p) => ({ kind: 'file', name: p, hint: 'file in the work folder' }))
    return [...top, ...f].slice(0, 9)
  }

  /**
   * The @[name] mentions of a message, resolved: skills and files become text to give the model, an agent becomes a role and the tools it may use.
   * @returns {Promise<{ context: string, persona: string, only: string[] | null }>}
   */
  async function expand(text, folder) {
    const names = [...new Set([...String(text).matchAll(/@\[([^\]]+)\]/g)].map((m) => m[1]))]
    if (!names.length) return { context: '', persona: '', only: null }
    const [skills, agents, fl] = await Promise.all([all('skills'), all('agents'), folderFiles(folder)])
    const blocks = []
    let persona = ''
    let only = null
    for (const n of names) {
      const skill = skills.find((s) => s.name === n)
      const agent = agents.find((a) => a.name === n)
      if (skill) blocks.push(`[Skill: ${skill.name}]\n${skill.body}`)
      else if (agent) {
        persona = `${persona}${persona ? '\n' : ''}${agent.body}`
        only = [...(only || []), ...agent.tools]
      } else if (fl.includes(n)) {
        const dir = String(folder ?? getSettings().workFolder).replace(/[\\/]+$/, '')
        const r = await link.call('fs_read', { path: `${dir}/${n}`, limit: MAX_FILE })
        let body = ''
        try {
          body = JSON.parse(r.text).content ?? r.text
        } catch {
          body = r.text
        }
        blocks.push(`[File: ${n}]\n${String(body).slice(0, MAX_FILE)}`)
      }
    }
    return { context: blocks.join('\n\n'), persona, only }
  }

  const skill = async (name) => {
    const s = (await all('skills')).find((x) => x.name === name)
    return s ? [true, s.body] : [false, `no skill called "${name}"`]
  }
  const agentOf = async (name) => (await all('agents')).find((x) => x.name === name) || null

  const NAME = /^[a-z0-9][a-z0-9_-]{0,40}$/
  /** Make or change a skill or an agent (a file the person can also edit): [ok, words]. */
  async function save(kind, { name, description = '', tools = '', body = '' }) {
    if (!NAME.test(String(name))) return [false, 'a name is lowercase letters, digits, - and _ (up to 41)']
    if (!String(body).trim()) return [false, 'say what the instructions are']
    const list = Array.isArray(tools) ? tools.join(', ') : String(tools)
    await files.write(
      `${kind}/${name}.md`,
      write(
        kind,
        name,
        String(description || body)
          .replace(/\n/g, ' ')
          .trim()
          .slice(0, 160),
        list,
        String(body).slice(0, 8000),
      ),
    )
    return [true, `saved ${kind === 'skills' ? 'skill' : 'agent'} "${name}"`]
  }
  async function remove(kind, name) {
    if ((await files.read(`${kind}/${name}.md`)) === null)
      return [false, `no ${kind === 'skills' ? 'skill' : 'agent'} called "${name}"`]
    await files.remove(`${kind}/${name}.md`)
    return [true, `removed "${name}"`]
  }

  return { save, remove, mentions, expand, skill, agentOf, skills: () => all('skills'), agents: () => all('agents') }
}
