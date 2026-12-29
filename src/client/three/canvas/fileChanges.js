// What a reply changed in files, read from its own tool rows (never invented): per call a change (created, wrote, edited, deleted, moved) with its +N −M lines
// and the lines themselves as a diff, and per reply a summary ("3 files changed +42 −7"). Pure, so it can be tested.

const lines = (t) => {
  const s = typeof t === 'string' ? t : ''
  if (!s) return []
  const l = s.split('\n')
  if (l.at(-1) === '') l.pop()
  return l
}
const str = (...vs) => vs.find((v) => typeof v === 'string')
const OLD = ['old_string', 'oldText', 'old', 'find']
const NEW = ['new_string', 'newText', 'new', 'replace']
const pickKey = (e, keys) =>
  e && typeof e === 'object' ? keys.map((k) => e[k]).find((v) => typeof v === 'string') : undefined

/** The lines that differ between two texts: what both share at the start and the end is trimmed (one line of it kept for context), the rest is "-" then "+". */
export function diffRows(oldText, newText, ctx = 1) {
  const o = lines(oldText),
    n = lines(newText)
  let p = 0
  while (p < o.length && p < n.length && o[p] === n[p]) p++
  let q = 0
  while (q < o.length - p && q < n.length - p && o[o.length - 1 - q] === n[n.length - 1 - q]) q++
  const rows = []
  for (const s of o.slice(Math.max(0, p - ctx), p)) rows.push({ sign: ' ', s })
  for (const s of o.slice(p, o.length - q)) rows.push({ sign: '-', s })
  for (const s of n.slice(p, n.length - q)) rows.push({ sign: '+', s })
  for (const s of n.slice(n.length - q, n.length - q + ctx)) rows.push({ sign: ' ', s })
  return { rows, add: n.length - p - q, del: o.length - p - q }
}

/** A new file's lines, all added, numbered from 1. */
const created = (text) => {
  const rows = lines(text).map((s, i) => ({ sign: '+', s, no: i + 1 }))
  return { rows, add: rows.length, del: 0 }
}

const EDITISH = /(write|edit|patch|replace|append)/
const name = (r) => String(r?.args?.tool || r?.name || '').toLowerCase()
const argsOf = (r) => (r?.args && typeof r.args === 'object' ? r.args : {})

/**
 * The change one call made, or null when it changed no file. `status`: created (a new file, when its result says so), wrote (a file written whole),
 * edited (some lines replaced), deleted, moved, folder.
 * @returns {null | { path: string, status: string, add: number, del: number, rows: { sign: string, s: string, no?: number, dim?: boolean }[], from?: string }}
 */
export function changeOf(r) {
  const n = name(r),
    a = argsOf(r)
  if (n === 'fs_delete' && a.path) return { path: String(a.path), status: 'deleted', add: 0, del: 0, rows: [] }
  if (n === 'fs_mkdir' && a.path) return { path: String(a.path), status: 'folder', add: 0, del: 0, rows: [] }
  if (n === 'fs_move' && (a.from || a.to))
    return { path: String(a.to || a.from), from: String(a.from || ''), status: 'moved', add: 0, del: 0, rows: [] }
  const path = a.path || a.file
  if (!path || !EDITISH.test(n)) return null
  const edits = Array.isArray(a.edits) ? a.edits : [a],
    pairs = edits.map((e) => [pickKey(e, OLD), pickKey(e, NEW)]).filter(([o, w]) => o != null || w != null)
  if (pairs.length) {
    const rows = []
    let add = 0,
      del = 0
    pairs.forEach(([o, w], i) => {
      const d = diffRows(o ?? '', w ?? '')
      if (i) rows.push({ sign: ' ', s: '⋯', dim: true })
      rows.push(...d.rows)
      add += d.add
      del += d.del
    })
    return { path: String(path), status: 'edited', add, del, rows }
  }
  const body = str(a.content, a.text, a.data, a.body)
  if (body == null) return null
  const c = created(body),
    isNew = /\b(created|new file)\b/i.test(String(r.result || ''))
  return { path: String(path), status: isNew ? 'created' : /append/.test(n) ? 'edited' : 'wrote', ...c }
}

/** The verb of a change for a step line. */
export const CHANGE_VERB = {
  created: 'Created',
  wrote: 'Wrote',
  edited: 'Edited',
  deleted: 'Deleted',
  moved: 'Moved',
  folder: 'Made the folder',
}

/**
 * Everything a reply changed, from its tool rows: the files (a file changed twice is one, its lines together) and the totals. A call that failed or is still
 * running changed nothing; a folder made is not a file changed.
 * @returns {{ files: any[], add: number, del: number }}
 */
export function summarize(list) {
  const by = new Map()
  for (const r of list || []) {
    if (r?.status === 'error' || r?.status === 'running') continue
    const c = changeOf(r)
    if (!c || c.status === 'folder') continue
    const at = by.get(c.path)
    if (!at || c.status === 'deleted' || c.status === 'moved') by.set(c.path, c)
    else {
      at.add += c.add
      at.del += c.del
      if (c.rows.length) at.rows = [...at.rows, { sign: ' ', s: '⋯', dim: true }, ...c.rows]
      if (at.status === 'edited' && c.status === 'wrote') at.status = 'wrote' // the later whole-file write is what the file is now
    }
  }
  const files = [...by.values()]
  return { files, add: files.reduce((t, f) => t + f.add, 0), del: files.reduce((t, f) => t + f.del, 0) }
}

/** "3 files changed", "1 file changed". */
export const filesWord = (n) => `${n} ${n === 1 ? 'file' : 'files'} changed`

/** A path as its name and where it is (the folder, muted, is drawn after the name). */
export function splitPath(p) {
  const s = String(p).replace(/\/+$/, ''),
    i = s.lastIndexOf('/')
  return i < 0 ? { name: s, dir: '' } : { name: s.slice(i + 1), dir: s.slice(0, i) }
}
