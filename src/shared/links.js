// ── Links between files, the way a notebook has them ───────────────────────────────────────────────────────────────────────────────
// [[Note]] links to a note by its file name or its title, [[Note|shown as]] and [[Note#Heading]] are the same link, and #tag marks a file.
// Pure: it reads text and says what links where. Nothing is stored: the graph is made again from the files each time it is asked for,
// so the files are the only truth and there is no index to go wrong. Code (fenced or inline) is not read for links or tags.
const blank = (m) => m.replace(/[^\n]/g, ' ')
/** The text with code blocks, inline code, HTML comments and a chat's tool lines made blank (same length, same lines). */
const prose = (text) =>
  String(text)
    .replace(/```[\s\S]*?```/g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/^ {4}- (?:tool|error|hint) .*$/gm, blank)
    .replace(/`[^`\n]*`/g, blank)

const LINK = /\[\[([^[\]|#\n]+?)(?:#([^[\]|\n]+))?(?:\|([^[\]\n]+))?\]\]/g

/** Every [[link]] in a text: [{ target, heading, alias }] in order, repeats kept. */
export const parseLinks = (text) =>
  [...prose(text).matchAll(LINK)].map((m) => ({
    target: m[1].trim(),
    heading: m[2]?.trim() || '',
    alias: m[3]?.trim() || '',
  }))

/** The #tags of a text, lower case, once each (a tag is # then a letter, in text, not in a link or a heading marker). */
export const parseTags = (text) => [
  ...new Set([...prose(text).matchAll(/(?:^|[\s(])#([A-Za-z][\w/-]*)/g)].map((m) => m[1].toLowerCase())),
]

const stem = (path) => path.replace(/\.[^./]+$/, '')
const base = (path) => stem(path.split('/').pop())
const key = (s) =>
  String(s)
    .trim()
    .toLowerCase()
    .replace(/\.(md|js)$/, '')

/** A file's title: front matter `title:`, else its first `# ` heading, else its name. */
export function titleOf(path, text) {
  const t = String(text)
  const fm = /^---\n(?:[\s\S]*?\n)?title:\s*(.+)\n(?:[\s\S]*?\n)?---/.exec(t)
  if (fm) return fm[1].trim()
  const h = /^#\s+(.+)$/m.exec(prose(t))
  return h ? h[1].trim() : base(path)
}

const kindOf = (path) => {
  const top = path.split('/')[0]
  return { chats: 'chat', routines: 'routine', runs: 'run' }[top] || 'note'
}

/**
 * @param {{ path: string, text: string }[]} files
 * @returns {{ nodes: {path,title,kind,tags}[], links: {from,to}[], backlinks: Record<string,string[]>, tags: Record<string,string[]>, unresolved: {from,target}[] }}
 */
export function buildGraph(files) {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path))
  // how a link finds its file: the full path, then the file name, then the title (first match, in path order)
  const find = new Map()
  const add = (k, path) => {
    if (k && !find.has(k)) find.set(k, path)
  }
  for (const f of sorted) add(key(f.path), f.path)
  for (const f of sorted) add(key(base(f.path)), f.path)
  for (const f of sorted) add(key(titleOf(f.path, f.text)), f.path)
  const nodes = []
  const links = []
  const backlinks = {}
  const tags = {}
  const unresolved = []
  for (const f of sorted) {
    const fileTags = parseTags(f.text)
    nodes.push({ path: f.path, title: titleOf(f.path, f.text), kind: kindOf(f.path), tags: fileTags })
    for (const t of fileTags) (tags[t] ||= []).push(f.path)
    const seen = new Set()
    for (const l of parseLinks(f.text)) {
      const to = find.get(key(l.target))
      if (!to) unresolved.push({ from: f.path, target: l.target })
      else if (to !== f.path && !seen.has(to)) {
        seen.add(to)
        links.push({ from: f.path, to })
        ;(backlinks[to] ||= []).push(f.path)
      }
    }
  }
  return { nodes, links, backlinks, tags, unresolved }
}
