// What goes with a message besides its words: files and folders as their paths on this computer, skills and agents by name. Nothing is uploaded: the message
// ends with a short list, and the model reads what it needs from there. Pure (no drawing, no network), so it can be tested.
// The daemon reads the same list (zod-daemon hub/attached.go): change both together.

/** @typedef {{ name: string, kind: string, path?: string }} Attached  kind: file | folder | skill | agent */

const HEAD = 'Attached (by path, read when needed):'
const LIST = /(?:^|\n\n)Attached \(by path, read when needed\):((?:\n- (?:file|folder|skill|agent): [^\n]+)+)\s*$/
const ICONS = { file: 'file', folder: 'folder', skill: 'zap', agent: 'bot' }

export const attIcon = (a) => ICONS[a?.kind] || 'file'
export const baseName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p)
/** @returns {Attached} */
export const byPath = (path, kind = 'file') => ({ name: baseName(path), kind, path })

/** The words with the list of what is attached under them, as the model gets them. */
export function withAttached(text, list) {
  const rows = (list || [])
    .filter((a) => a.path || a.kind === 'skill' || a.kind === 'agent')
    .map((a) => `- ${a.kind}: ${a.path || `@[${a.name}]`}`)
  return rows.length ? [text, `${HEAD}\n${rows.join('\n')}`].filter(Boolean).join('\n\n') : text
}

/** The other way round: a saved message as its words and what was attached. */
export function splitAttached(full) {
  const s = String(full || ''),
    m = LIST.exec(s)
  if (!m) return { text: s, list: [] }
  const list = m[1]
    .trim()
    .split('\n')
    .map((l) => {
      const [, kind, what] = /^- (\w+): (.+)$/.exec(l) || []
      return kind === 'skill' || kind === 'agent' ? { name: what.replace(/^@\[|\]$/g, ''), kind } : byPath(what, kind)
    })
  return { text: s.slice(0, m.index), list }
}

/** A message of the person as the chat keeps it. */
export function userParts(full, old = []) {
  const { text, list } = splitAttached(full),
    refs = list.length ? list : old.map((f) => ({ name: f.name, kind: 'file' }))
  return { t: text, files: refs.map((f) => f.name), fileRefs: refs }
}

/** The paths of dropped or pasted files, when the file manager passed them along as text (a browser itself never says where a file is). */
export function pathsIn(text, names) {
  const out = []
  for (const raw of String(text || '').split(/\r?\n/)) {
    let p = raw.trim()
    try {
      if (/^file:\/\//i.test(p)) p = decodeURIComponent(new URL(p).pathname).replace(/^\/([A-Za-z]:)/, '$1')
    } catch {
      continue
    }
    if (/^(\/|[A-Za-z]:[\\/])/.test(p) && names.includes(baseName(p)) && !out.includes(p)) out.push(p)
  }
  return out
}

/** What came of asking the daemon for its file or folder window: { paths }, { error }, or {} when the person closed it. */
export function filesOutcome(status, answer) {
  if (!status?.paired) return { error: 'Attaching a file needs the Zod daemon: install and pair it first' }
  if (status.remote)
    return { error: "Your daemon is on another computer: write the file's path there in your message instead" }
  const paths = answer?.paths || (answer?.path ? [answer.path] : [])
  if (answer?.ok && paths.length) return { paths }
  if (answer?.cancelled) return {}
  const why = String(answer?.error || '')
  if (/not in the daemon's hub yet|not available in the browser/i.test(why))
    return { error: "Update your Zod daemon to choose files, or write the file's path in your message" }
  if (/already open/i.test(why)) return { error: why }
  return { error: `No file window opened, so write the file's path in your message${why ? ` (${why})` : ''}` }
}
