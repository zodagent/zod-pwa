// The folder a chat works in is the whole of what its file tools may see: a path is read inside it (a relative one from it), a listing with no path is that folder,
// a command starts in it, and a path that leads outside it is refused with the reason. (A shell command can still touch anything its program does: the
// person's approval is what guards that.)
const PATH_ARGS = {
  fs_list: ['path'],
  fs_stat: ['path'],
  fs_read: ['path'],
  fs_write: ['path'],
  fs_mkdir: ['path'],
  fs_delete: ['path'],
  fs_move: ['from', 'to'],
}
const CWD_TOOLS = new Set(['shell_run', 'shell_start'])
const ABSOLUTE = /^([\\/]|[A-Za-z]:[\\/])/

/** The parts of a path with . and .. resolved ('' parts dropped); null when .. climbs above the start. */
function parts(p) {
  const out = []
  for (const s of String(p).split(/[\\/]+/)) {
    if (!s || s === '.') continue
    if (s === '..') {
      if (!out.length) return null
      out.pop()
    } else out.push(s)
  }
  return out
}

/** { path } for a path inside `folder` (a relative one is read from it, none means the folder itself), or { error }. */
export function inside(folder, given) {
  const root = String(folder).replace(/[\\/]+$/, '')
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  const lead = /^[A-Za-z]:/.test(root) ? root.slice(0, 2) : '' // a drive letter stays as it is
  const base = parts(lead ? root.slice(2) : root) || []
  const g = String(given ?? '').trim()
  if (!g) return { path: root }
  const refuse = {
    error: `${g} is outside the folder ${root}: this chat works only in that folder. If the person wants to work somewhere else, call chat_manage with op "move" and that folder (they are asked first) or op "new" with a folder, then go on; do not ask them to copy files into ${root}.`,
  }
  const home = root.startsWith('~') // a folder written from home (~/Documents): paths into it are written the same way
  if (g.startsWith('~') && !home) return refuse
  const want = parts(g.startsWith('~') || ABSOLUTE.test(g) ? g.replace(/^[A-Za-z]:/, '') : `${base.join('/')}/${g}`)
  if (!want || want.length < base.length || base.some((s, i) => want[i] !== s)) return refuse
  return { path: `${home ? '' : `${lead}${sep}`}${want.join(sep)}` }
}

/** The arguments to send for a call, or { error } when it reaches outside the folder. With no folder chosen nothing changes. */
export function scopeCall(name, args, folder) {
  if (!folder) return { args }
  const next = { ...args }
  for (const k of PATH_ARGS[name] || []) {
    if (!next[k] && !(name === 'fs_list' && k === 'path')) continue // a missing path is the daemon's complaint, except a listing, which is the folder
    const r = inside(folder, next[k])
    if (r.error) return { error: r.error }
    next[k] = r.path
  }
  if (CWD_TOOLS.has(name)) {
    const r = inside(folder, next.cwd)
    if (r.error) return { error: r.error }
    next.cwd = r.path
  }
  return { args: next }
}

/** What a chat file records of its folder: the path and the project's name (its last part), so the chat is in that folder in any window. */
export const folderMeta = (folder) => ({
  folder,
  project: String(folder)
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop(),
})
