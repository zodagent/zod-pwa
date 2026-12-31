// The + in the message box: files and folders from the computer's own window (the daemon opens it and answers with the paths), skills and agents, and the @ list.
import { dirty, folderNow, st } from './appState.js'
import { byPath, filesOutcome, pasteOutcome, pathsIn } from './attached.js'
import { LIVE } from './chatActions.js'
import { note } from './chatSay.js'
import { closePick } from './pickEngine.js'
import { G } from './shared.js'

/** Put something on the next message, once. */
function attach(list) {
  for (const a of list)
    if (!st.att.some((b) => b.kind === a.kind && (b.path || b.name) === (a.path || a.name))) st.att.push(a)
  st.kb = 'input'
  G.focusSink()
  dirty()
}

let open = false // the computer's window is up: another press does not ask for a second one

async function choose(kind) {
  if (open) return note('info', 'The window is already open. Look for it behind your other windows.')
  open = true
  try {
    const status = LIVE ? await fetch('/api/daemon').then((r) => r.json()) : null,
      ask = kind === 'folder' ? LIVE?.pickFolder : LIVE?.pickFiles,
      got = filesOutcome(status, status?.paired && !status.remote ? await ask(folderNow()) : null)
    if (got.paths) attach(got.paths.map((p) => byPath(p, kind)))
    else if (got.error) note('danger', got.error)
  } catch {
    note('danger', 'I could not reach the Zod daemon to open the file window. Is it running?')
  } finally {
    open = false
    dirty()
  }
}

const MAX_PICTURE = 12 << 20 // what the daemon takes and can show again

/** A file's bytes as base64. */
const base64Of = (file) =>
  new Promise((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1] || '')
    r.onerror = () => no(r.error)
    r.readAsDataURL(file)
  })

/** Pasted pictures (a screenshot has no file): the daemon keeps each as a file, and that file is attached by its path. */
async function keepPictures(files) {
  for (const f of files) {
    if (f.size > MAX_PICTURE) {
      note('danger', 'That picture is too big to paste (12 MB at most). Save it as a file and attach that.')
      continue
    }
    try {
      const got = pasteOutcome(await LIVE.pastePicture(await base64Of(f)))
      if (got.path) attach([byPath(got.path)])
      else note('danger', got.error)
    } catch {
      note('danger', 'I could not reach the Zod daemon to keep the picture. Is it running?')
    }
  }
}

/** Files dropped or pasted: by path when it came along. A pasted picture is kept by the daemon; for the rest the file window, because a browser does not say where a file is. */
function takeFiles(data, pasted = false) {
  const files = Array.from(data?.files || []),
    names = files.map((f) => f.name),
    paths = pathsIn(`${data.getData('text/uri-list')}\n${data.getData('text/plain')}`, names)
  if (paths.length) return attach(paths.map((p) => byPath(p)))
  if (pasted && files.every((f) => f.type.startsWith('image/'))) return void keepPictures(files)
  note('info', `The browser does not tell me where ${names[0] || 'that file'} is. Choose it in the window that opens.`)
  void choose('file')
}

G.takeFiles = takeFiles

/** The skills or agents in the library, as rows of the list. */
async function libraryRows(dir, kind) {
  const names = (await LIVE.files.list(dir)).filter((e) => e.name.endsWith('.md')).map((e) => e.name)
  return Promise.all(
    names.map(async (n) => {
      const t = (await LIVE.files.read(`${dir}/${n}`)) || '',
        name = /^name:\s*(.+)$/m.exec(t)?.[1].trim() || n.slice(0, -3)
      return {
        k: 'pick',
        a: name,
        b: /^description:\s*(.+)$/m.exec(t)?.[1].trim() || '',
        kind,
        fn: () => attach([{ name, kind }]),
      }
    }),
  )
}

/** Opens (or closes) the list over the message box. What was typed comes back when it closes; typing filters the list. */
export function attachMenu() {
  if (st.pick) return closePick()
  const row = (a, b, fn) => ({ k: 'pick', a, b, fn }),
    p = {
      all: [
        row('Files…', 'by their path, nothing is uploaded', () => choose('file')),
        row('Folder…', 'by its path, for Zod to look in', () => choose('folder')),
        row('Mention…', 'a file of this folder, a chat, a page (@)', () => {
          st.input = `${st.input}${st.input && !/\s$/.test(st.input) ? ' ' : ''}@`
          attach([])
        }),
      ],
      sel: 0,
      off: 0,
      search: true,
      draft: st.input,
      ph: 'Attach: type to find a skill or agent',
    }
  st.pick = p
  st.input = ''
  st.menu = null
  st.kb = 'input'
  G.focusSink()
  dirty()
  if (!LIVE) return
  // the first look at the library puts Zod's own skills in it, so it is asked for before the files are listed
  fetch('/api/mentions?q=')
    .then(() => Promise.all([libraryRows('skills', 'skill'), libraryRows('agents', 'agent')]))
    .then((l) => p.all.push(...l.flat()))
    .catch(() => {}) // the files and folders are still there
    .finally(dirty)
}
