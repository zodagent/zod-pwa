// ── The workspace: what Zod keeps, as plain files in one folder ────────────────────────────────────────────────────────
// <data folder>/workspace/ holds the things a person (or an agent, or any editor) can open and read: chats, routines, agents and settings, and the
// same shape for whatever moves here next. Paths are relative and confined to the folder; a write is atomic (a half-written file is never
// seen); the backup takes the whole folder (backup/files.js). No index, no schema: the files are the truth.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { dataFolder } from './data-root.js'

const workspaceRoot = () => join(dataFolder(), 'workspace')

function inside(path) {
  const root = resolve(workspaceRoot())
  const full = resolve(root, path)
  const rel = relative(root, full)
  if (!path || isAbsolute(path) || rel === '' || rel.startsWith(`..${sep}`) || rel === '..')
    throw new Error(`${path} is not a path inside the workspace`)
  return full
}

export const read = (path) => {
  try {
    return readFileSync(inside(path), 'utf8')
  } catch (e) {
    if (e?.code === 'ENOENT') return null
    throw e
  }
}

export function write(path, text) {
  const full = inside(path)
  mkdirSync(dirname(full), { recursive: true })
  const tmp = `${full}.${process.pid}.tmp`
  writeFileSync(tmp, String(text))
  renameSync(tmp, full)
}

export const remove = (path) => rmSync(inside(path), { force: true, recursive: true })

/** When a file was last written (ms), or 0 when there is none. */
export function mtime(path) {
  try {
    return statSync(inside(path)).mtimeMs
  } catch {
    return 0
  }
}

/** The names in a folder of the workspace ([] when it does not exist), files and folders, without temporary files. */
export function list(dir = '.') {
  const root = resolve(workspaceRoot())
  const full = dir === '.' ? root : inside(dir)
  if (!existsSync(full) || !lstatSync(full).isDirectory()) return []
  return readdirSync(full).filter((n) => !n.endsWith('.tmp'))
}
export const pathOf = (path) => inside(path)
