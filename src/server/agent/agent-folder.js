// ── The agent folder: what the backup takes of it ──────────────────────────────────────────────────────────────────────────────────
// <agent folder> holds what the app keeps of each chat (chats/<id>.md, the readable text the window shows). The backup takes it whole
// as one envelope of plain files; a restore puts a copy back and keeps the folder that was there beside it, never deleting it.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { isBusy } from '../../engine/busy.js'
import { piFolder } from '../core/data-root.js'

export const AGENT_SCHEMA_VERSION = 2 // the envelope: { version, files: { 'name': text } }

/** The folder that holds the chats. */
export function agentStoragePath() {
  return piFolder() // outside the environment: see core/data-root.js
}

function filesOf(dir, base = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = lstatSync(full)
    if (st.isSymbolicLink()) throw new Error('the agent folder must hold plain files, not symlinks')
    if (st.isDirectory()) filesOf(full, base, out)
    else if (!name.endsWith('.tmp')) out[relative(base, full).split(sep).join('/')] = readFileSync(full, 'utf8')
  }
  return out
}

/** A copy of the folder's files: { version, files: { 'name.jsonl': text } }. */
export async function snapshotAgentStorage(path = agentStoragePath()) {
  const files = existsSync(path) ? filesOf(path) : {}
  return preflightAgentSnapshot({ version: AGENT_SCHEMA_VERSION, files })
}

export function preflightAgentSnapshot(snapshot) {
  if (!snapshot || snapshot.version !== AGENT_SCHEMA_VERSION || !snapshot.files || typeof snapshot.files !== 'object')
    throw new Error('the backup has an unsupported or missing version')
  const files = {}
  for (const [name, text] of Object.entries(snapshot.files)) {
    if (typeof text !== 'string') throw new Error(`the backup file ${name} is not text`)
    const parts = name.split('/')
    if (!name || name.startsWith('/') || parts.some((p) => p === '..' || p === '' || p === '.'))
      throw new Error(`the backup has an unsafe file name: ${name}`)
    if (name.endsWith('.jsonl'))
      for (const line of text.split('\n').filter(Boolean))
        try {
          JSON.parse(line)
        } catch {
          throw new Error(`the backup has invalid JSON in ${name}`)
        }
    files[name] = text
  }
  return { version: AGENT_SCHEMA_VERSION, files }
}

/** Put a copy of the files back. The folder that was there is kept beside it, never deleted. */
export async function restoreAgentSnapshot(snapshot, targetPath = agentStoragePath()) {
  const checked = preflightAgentSnapshot(snapshot)
  if (isBusy()) throw new Error('work is running and the agent folder cannot be restored under it')
  const stage = `${targetPath}.restoring`
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  for (const [name, text] of Object.entries(checked.files)) {
    const to = join(stage, name)
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, text)
  }
  if (existsSync(targetPath)) renameSync(targetPath, `${targetPath}.before-restore-${Date.now()}`)
  renameSync(stage, targetPath)
  return { files: Object.keys(checked.files).length, name: basename(targetPath) }
}
