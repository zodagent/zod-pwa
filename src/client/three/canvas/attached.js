// What goes with a message besides its words: files and folders as their paths on this computer, skills and agents by name. Nothing is uploaded: the message
// ends with a short list, and the model reads what it needs from there. Pure (no drawing, no network), so it can be tested.
// The daemon reads the same list (zod-daemon hub/attached.go): change both together.

// A reply to one message of Zod travels the same way: the words, then that message quoted, then the list.

/** @typedef {{ name: string, kind: string, path?: string, text?: string }} Attached  kind: file | folder | skill | agent | reply (text: what is quoted) */

const HEAD = 'Attached (by path, read when needed):'
const LIST = /(?:^|\n\n)Attached \(by path, read when needed\):((?:\n- (?:file|folder|skill|agent): [^\n]+)+)\s*$/
const REPLY_HEAD = 'In reply to your message:'
const REPLY = /(?:^|\n\n)In reply to your message:((?:\n>[^\n]*)+)\s*$/
const ICONS = { file: 'file', folder: 'folder', skill: 'zap', agent: 'bot' }

export const attIcon = (a) => ICONS[a?.kind] || 'file'
export const baseName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p)
/** @returns {Attached} */
export const byPath = (path, kind = 'file') => ({ name: baseName(path), kind, path })

/** The one message being replied to, among what goes with a message. */
export const replyOf = (list) => (list || []).find((a) => a?.kind === 'reply') || null
/** Everything else that goes with it. */
export const notReply = (list) => (list || []).filter((a) => a?.kind !== 'reply')

/** What is quoted of a message: all of it, or the start and the end of a long one (the model has the whole in the chat, this says which one is meant). */
export function quoteOf(text) {
  const t = String(text || '')
    .replace(/\r\n?/g, '\n')
    .trim()
  return t.length > 1600 ? `${t.slice(0, 1000).trimEnd()}\n[…]\n${t.slice(-500).trimStart()}` : t
}

/** A reply to a message, to go with the next one. Its name is the message on one line, without the markdown marks. @returns {Attached} */
export function replyTo(text) {
  const q = quoteOf(text),
    name = q
      .replace(/[#*`>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  return { kind: 'reply', name: name.slice(0, 200) || 'Message', text: q }
}

/** The words with the list of what is attached under them, as the model gets them. */
export function withAttached(text, list) {
  const rows = (list || [])
    .filter((a) => a.path || a.kind === 'skill' || a.kind === 'agent')
    .map((a) => `- ${a.kind}: ${a.path || `@[${a.name}]`}`)
  const re = replyOf(list),
    quote = re?.text ? `${REPLY_HEAD}\n${re.text.replace(/^/gm, '> ')}` : ''
  if (!rows.length && !quote) return text
  return [text, quote, rows.length ? `${HEAD}\n${rows.join('\n')}` : ''].filter(Boolean).join('\n\n')
}

/** The other way round: a saved message as its words and what was attached. */
export function splitAttached(full) {
  const s = String(full || ''),
    m = LIST.exec(s),
    said = m ? s.slice(0, m.index) : s,
    q = REPLY.exec(said),
    list = q ? [replyTo(q[1].slice(1).replace(/^> ?/gm, ''))] : []
  for (const l of m ? m[1].trim().split('\n') : []) {
    const [, kind, what] = /^- (\w+): (.+)$/.exec(l) || []
    list.push(kind === 'skill' || kind === 'agent' ? { name: what.replace(/^@\[|\]$/g, ''), kind } : byPath(what, kind))
  }
  return { text: q ? said.slice(0, q.index) : said, list }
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

/** Is this clipboard words that brought a picture of themselves along (cells of a spreadsheet, a piece of a document)? Then the words are what is pasted. */
export function wordsFirst(files, text) {
  const t = String(text || '').trim(),
    drawn = files.every((f) => /^image\//.test(f.type) && /^image\.\w+$/.test(f.name))
  return (
    !!t &&
    drawn &&
    !/^\S+:\/\/\S+$/.test(t) &&
    !pathsIn(
      t,
      files.map((f) => f.name),
    ).length
  )
}

/** What came of giving the daemon a pasted picture to keep: { path } or { error }. */
export function pasteOutcome(answer) {
  if (answer?.ok && answer.path) return { path: answer.path }
  const why = String(answer?.error || '')
  if (/not in the daemon's hub yet|not available in the browser/i.test(why))
    return { error: 'Update your Zod daemon to paste pictures' }
  return { error: `The picture was not attached${why ? `: ${why}` : ''}` }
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
