// ── A chat as markdown: the one reader and writer of the format (the server writes the files, the canvas reads them) ──────────────────
// See server/chat/chat-files.js for the shape of the file. Pure: no files, no registry.

const KEEP_OUT = new Set(['role', 'text', 'toolRuns', 'error', 'thinking', 'flowLog', 'archive', 'thought'])
const SUMMARY = 160

const oneLine = (v, n = SUMMARY) => {
  const s = (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v))
    .replace(/\s+/g, ' ')
    .replace(/ → /g, ' -> ')
    .trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

// a line of text that would read as structure (a turn heading, the meta comment, a tool line) is escaped with a backslash
const STRUCT = /^(\\*)(## |<!-- | {4}- (?:tool|error|hint|thought) )/
const escapeText = (text) =>
  String(text)
    .split('\n')
    .map((l) => (STRUCT.test(l) ? `\\${l}` : l))
    .join('\n')
const unescapeText = (text) =>
  text
    .split('\n')
    .map((l) => (/^\\+(## |<!-- | {4}- (?:tool|error|hint|thought) )/.test(l) ? l.slice(1) : l))
    .join('\n')

const iso = (ms) => (ms ? new Date(ms).toISOString() : '')
const ms = (s) => {
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : 0
}

/** One chat as markdown. */
export function toMarkdown(run) {
  const out = [`# ${oneLine(run.title || 'New chat', 200)}`, '', `- id: ${run.id}`]
  if (run.createdAt) out.push(`- created: ${iso(run.createdAt)}`)
  if (run.updatedAt) out.push(`- updated: ${iso(run.updatedAt)}`)
  out.push(`- kind: ${run.type || 'direct'}`)
  if (run.subagentOf) out.push(`- parent: ${run.subagentOf}`)
  if (run.context) out.push(`- context: ${Math.round(run.context)}`)
  if (run.folder) out.push(`- folder: ${oneLine(run.folder, 300)}`)
  if (run.project) out.push(`- project: ${oneLine(run.project, 80)}`)
  for (const m of run.messages || []) {
    if (!m?.role) continue
    // an assistant bubble that never got a word (the model returned nothing) is not kept: the notice that follows says what happened
    if (
      m.role === 'assistant' &&
      !String(m.text || '').trim() &&
      !(m.toolRuns || []).length &&
      !m.streaming &&
      !m.thinking &&
      !m.error
    )
      continue
    const meta = Object.fromEntries(
      Object.entries(m).filter(([k, v]) => !KEEP_OUT.has(k) && v !== undefined && v !== null),
    )
    out.push('', `## ${m.role}`)
    if (Object.keys(meta).length) out.push(`<!-- ${JSON.stringify(meta).replace(/--/g, '-\\u002d')} -->`)
    out.push('', escapeText(String(m.text || '')).replace(/\n+$/, ''))
    const lines = []
    // what the model thought, kept whole on one line (a JSON string: its line breaks are \n inside it) so a reloaded chat still shows it
    if (typeof m.thought === 'string' && m.thought.trim()) lines.push(`    - thought ${JSON.stringify(m.thought)}`)
    for (const t of m.toolRuns || []) {
      if (!t) continue
      const name = String(t.name || 'tool').replace(/\s+/g, '_')
      const a = argsLine(t.args)
      const r = oneLine(t.detail || t.result, 6000) // the whole answer, so a reloaded chat shows each call a script made
      lines.push(
        `    - tool ${name} ${String(t.status || 'ok').replace(/\s+/g, '_')} #${t.id ?? ''}${Number.isInteger(t.at) ? `@${t.at}` : ''}${a ? ` · ${a}` : ''}${r ? ` → ${r}` : ''}${byTag(t.by)}${t.image?.url ? ` ⟦image ${t.image.url} ${oneLine(t.image.name || '', 80).replace(/\s+/g, '_')}⟧` : ''}`,
      )
    }
    if (m.error) {
      lines.push(`    - error ${oneLine(m.error.message || m.error, 400)}`)
      if (m.error.hint) lines.push(`    - hint ${oneLine(m.error.hint, 400)}`)
    }
    if (lines.length) out.push('', ...lines)
  }
  return `${out.join('\n')}\n`
}

// A call's input is kept whole enough to read back as the call it was: JSON on one line (newlines are \n inside it), each long
// text (a plan's code) cut at CODE_MAX, and the arrow that separates the result written as \u2192 so it cannot split the line.
const CODE_MAX = 8000
const argsLine = (a) => {
  if (!a || typeof a !== 'object') return oneLine(a)
  const cut = Object.fromEntries(
    Object.entries(a).map(([k, v]) => [
      k,
      typeof v === 'string' && v.length > CODE_MAX ? `${v.slice(0, CODE_MAX)}…` : v,
    ]),
  )
  return JSON.stringify(cut).replace(/\u2192/g, '\\u2192')
}
// which models made a call, kept on its line apart from the arguments: ⟦by <chose> <wrote>⟧ (a name URL-encoded, "-" for none)
const byTag = (by) =>
  by && (by.chose || by.wrote)
    ? ` ⟦by ${by.chose ? encodeURIComponent(by.chose) : '-'} ${by.wrote ? encodeURIComponent(by.wrote) : '-'}⟧`
    : ''
const readBy = (c, w) => ({
  ...(c !== '-' ? { chose: decodeURIComponent(c) } : {}),
  ...(w !== '-' ? { wrote: decodeURIComponent(w) } : {}),
})
const readArgs = (s) => {
  if (s?.[0] !== '{') return s
  try {
    return JSON.parse(s)
  } catch {
    return s
  }
}

const readThought = (s) => {
  try {
    const v = JSON.parse(s)
    return typeof v === 'string' ? v : ''
  } catch {
    return ''
  }
}

const TOOL = /^ {4}- tool (\S+) (\S+) #(\S*)(?: · (.*?))?(?: → (.*))?$/

/** The chat a markdown file holds, as the run object the app and the agent tools use. */
export function fromMarkdown(text) {
  const lines = String(text).split('\n')
  const run = { id: '', title: '', type: 'direct', messages: [] }
  let i = 0
  if (lines[0]?.startsWith('# ')) {
    run.title = lines[0].slice(2).trim()
    i = 1
  }
  for (; i < lines.length && !/^## (user|assistant|system)\s*$/.test(lines[i]); i++) {
    const h = /^- (id|created|updated|kind|parent|project|folder|context): (.*)$/.exec(lines[i])
    if (!h) continue
    if (h[1] === 'id') run.id = h[2].trim()
    else if (h[1] === 'created') run.createdAt = ms(h[2])
    else if (h[1] === 'updated') run.updatedAt = ms(h[2])
    else if (h[1] === 'kind') run.type = h[2].trim() || 'direct'
    else if (h[1] === 'project') run.project = h[2].trim()
    else if (h[1] === 'folder') run.folder = h[2].trim()
    else if (h[1] === 'context') run.context = Number(h[2]) || 0
    else run.subagentOf = h[2].trim()
  }
  while (i < lines.length) {
    const role = /^## (user|assistant|system)\s*$/.exec(lines[i])?.[1]
    i++
    const body = []
    while (i < lines.length && !/^## (user|assistant|system)\s*$/.test(lines[i])) body.push(lines[i++])
    let meta = {}
    if (body[0]?.startsWith('<!-- ') && body[0].endsWith(' -->')) {
      try {
        meta = JSON.parse(body[0].slice(5, -4))
      } catch {
        /* a hand-edited comment: the turn is still read */
      }
      body.shift()
    }
    const toolRuns = []
    let error = null
    let thought = ''
    const textLines = []
    for (const l0 of body) {
      // a picture the tool returned ends its line: ⟦image <address> <name>⟧
      const im = / ⟦image (\S+) (\S*)⟧$/.exec(l0)
      const l1 = im ? l0.slice(0, im.index) : l0
      const by = / ⟦by (\S+) (\S+)⟧$/.exec(l1)
      const l = by ? l1.slice(0, by.index) : l1
      const t = TOOL.exec(l)
      if (t) {
        const at = /@(\d+)$/.exec(t[3])
        toolRuns.push({
          id: at ? t[3].slice(0, at.index) : t[3],
          ...(at ? { at: Number(at[1]) } : {}),
          name: t[1],
          status: t[2],
          ...(t[4] ? { args: readArgs(t[4]) } : {}),
          ...(t[5] ? { result: t[5] } : {}),
          ...(by ? { by: readBy(by[1], by[2]) } : {}),
          ...(im ? { image: { url: im[1], name: im[2].replace(/_/g, ' ') } } : {}),
        })
      } else if (l.startsWith('    - thought ')) thought = readThought(l.slice(14))
      else if (l.startsWith('    - error ')) error = { type: 'api', message: l.slice(12) }
      else if (l.startsWith('    - hint ') && error) error.hint = l.slice(11)
      else textLines.push(l)
    }
    while (textLines.length && !textLines[textLines.length - 1].trim()) textLines.pop()
    if (textLines[0] === '') textLines.shift()
    /** @type {any} */
    const msg = { ...meta, role, text: unescapeText(textLines.join('\n')) }
    if (toolRuns.length) msg.toolRuns = toolRuns
    if (error) msg.error = error
    if (thought) msg.thought = thought
    run.messages.push(msg)
  }
  return run.id ? run : null
}

// ── search: a plain scan of the chats  ────────────────────────────────────────────────────────────────────────────────────────────────────
const wordsOf = (q) => [
  ...new Set(
    String(q || '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]{2,}/gu) || [],
  ),
]

/** A short piece of `body` around the first place a query word appears, the word in [brackets]. */
function snippetOf(body, query) {
  const low = body.toLowerCase()
  let at = -1
  let hit = ''
  for (const w of wordsOf(query)) {
    const i = low.indexOf(w)
    if (i >= 0 && (at < 0 || i < at)) {
      at = i
      hit = w
    }
  }
  if (at < 0) return body.slice(0, 80)
  const from = Math.max(0, at - 40)
  const to = Math.min(body.length, at + hit.length + 60)
  return `${from ? '…' : ''}${body.slice(from, at)}[${body.slice(at, at + hit.length)}]${body.slice(at + hit.length, to)}${to < body.length ? '…' : ''}`
}

/** The chats whose words contain every word of `query` (title included), best first: [{ runId, runTitle, role, index, snippet }]. */
export function searchIn(runs, query, limit = 30) {
  const words = wordsOf(query)
  if (!words.length) return []
  const found = []
  for (const run of runs) {
    const turns = run.messages
      .map((m, index) => ({ index, role: m.role, body: String(m.text || '') }))
      .filter((t) => t.body)
    const all = [run.title || '', ...turns.map((t) => t.body)].join('\n').toLowerCase()
    if (!words.every((w) => all.includes(w))) continue
    const hit =
      turns.find((t) => words.every((w) => t.body.toLowerCase().includes(w))) ||
      turns.find((t) => words.some((w) => t.body.toLowerCase().includes(w))) ||
      turns[0]
    const count = words.reduce((n, w) => n + all.split(w).length - 1, 0)
    found.push({
      score: count + (words.every((w) => (run.title || '').toLowerCase().includes(w)) ? 5 : 0),
      at: run.updatedAt || run.createdAt || 0,
      hit: {
        runId: run.id,
        runTitle: run.title || '',
        role: hit?.role || '',
        index: hit?.index ?? 0,
        snippet: hit ? snippetOf(hit.body, query) : '',
      },
    })
  }
  return found
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .slice(0, limit)
    .map((f) => f.hit)
}
