// ── Where a chat is kept: in Pi's folder, not in the workspace ─────────────────────────────────────────────────────────────────────────
// What the window shows of a chat (its turns, as readable text) is <pi folder>/chats/<id>.md, beside Pi's own durable conversation. Pi's folder is
// the one place a person's conversations live, and the backup takes it whole (backup/orchestrate.js: the Pi snapshot), so there is no second
// copy to keep in step. The files stay readable: the files API and the model's files tools reach them as chats/<id>.md (read only).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { piFolder } from './data-root.js'
import { writeAtomic } from './files.js'

export const chatsDir = () => join(piFolder(), 'chats')
const fileOf = (id) => join(chatsDir(), `${encodeURIComponent(String(id))}.md`)

export function readChat(id) {
  try {
    return readFileSync(fileOf(id), 'utf8')
  } catch (e) {
    if (e?.code === 'ENOENT') return null
    throw e
  }
}

export function writeChat(id, text) {
  mkdirSync(chatsDir(), { recursive: true })
  writeAtomic(fileOf(id), String(text))
}

export const removeChat = (id) => rmSync(fileOf(id), { force: true })

/** The saved chat ids (file names without .md), unordered. */
export const chatIds = () =>
  existsSync(chatsDir())
    ? readdirSync(chatsDir())
        .filter((n) => n.endsWith('.md') && !n.endsWith('.tmp'))
        .map((n) => decodeURIComponent(n.slice(0, -3)))
    : []

export const chatMtime = (id) => {
  try {
    return statSync(fileOf(id)).mtimeMs
  } catch {
    return 0
  }
}
