// ── Settings that belong to one folder: <folder>/.zod/settings.json ───────────────────────────────────────────────────────────
// Like VS Code's .vscode: a folder the person works in carries its own settings in a hidden folder inside it, so they travel with the folder.
// It holds a full copy of the app's settings, made the first time the folder is used and then its own. The agent works in one folder at a time
// (settings.workFolder): that folder's settings lie over the app's for a run; settings.json is never changed by this.
// A folder can come from anywhere (a download, a clone), so what widens what the agent may do (shared/person-only.js: Auto mode, the permission
// tiers, a new address) is NOT taken from the file: the person's choice for those is kept in the private decisions folder and read from there.
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { PERSON_ONLY_SETTINGS } from '../../shared/person-only.js'
import { decisionPath } from './data-root.js'
import { readJson, writeJson } from './files.js'
import { isSecret } from './secrets.js'
import { appSettings } from './settings.js'

// a folder's copy never holds a key, and never which folder is in use (that belongs to the computer)
const allowed = (k, v) => k !== 'workFolder' && v !== undefined && v !== '' && !isSecret(k, v)
const plain = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {})

function folderDir(folder) {
  let s = String(folder || '').trim()
  if (s === '~' || s.startsWith('~/')) s = join(homedir(), s.slice(2))
  if (!s) return ''
  const dir = resolve(s)
  try {
    return statSync(dir).isDirectory() ? dir : ''
  } catch {
    return ''
  }
}

const fileOf = (dir) => join(dir, '.zod', 'settings.json')
const decisionOf = (dir) =>
  decisionPath('folder-settings', `${createHash('sha1').update(dir).digest('hex').slice(0, 24)}.json`)

/** The folder's own settings (what the file holds, plus the person's choices for the powers), or null when it has none yet. */
export function readFolderSettings(folder) {
  const dir = folderDir(folder)
  if (!dir || !existsSync(fileOf(dir))) return null
  const file = plain(readJson(fileOf(dir), {}))
  const mine = plain(readJson(decisionOf(dir), {}))
  const out = {}
  for (const [k, v] of Object.entries(file)) if (!PERSON_ONLY_SETTINGS.has(k) && allowed(k, v)) out[k] = v
  for (const [k, v] of Object.entries(mine)) if (PERSON_ONLY_SETTINGS.has(k) && allowed(k, v)) out[k] = v
  return out
}

/** Save the folder's settings (from the person's window): the file in the folder, and the person's choices for the powers apart. */
export function saveFolderSettings(folder, settings) {
  const dir = folderDir(folder)
  if (!dir) throw new Error('that is not a folder on this computer')
  const open = {}
  const mine = {}
  for (const [k, v] of Object.entries(plain(settings)).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!allowed(k, v)) continue
    ;(PERSON_ONLY_SETTINGS.has(k) ? mine : open)[k] = v
  }
  writeJson(fileOf(dir), open)
  writeJson(decisionOf(dir), mine, 0o600)
}

/** `settings` with the working folder's own settings over it. A new object; `settings` is not changed. */
export const withFolderSettings = (settings) => ({ ...settings, ...(readFolderSettings(settings?.workFolder) || {}) })

/** The app's settings as the working folder sees them: what a run should read. */
export const effectiveSettings = () => withFolderSettings(appSettings())

// ── A change made by the agent lands in the vault of the folder it works in ─────────────────────────────────────────────────────────
const listeners = new Set()
/** `fn({ folder, settings })` runs after a folder's settings were changed on the server (by the agent), so the open windows can show it. */
export const onFolderSettings = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** True when `folder` is a folder on this computer: the only kind that can have a vault. */
export const isVaultFolder = (folder) => !!folderDir(folder)

/**
 * Set one setting in the vault of `folder`. A folder without a vault yet gets one first, started from the main settings (what the window does
 * when a folder is opened); the person's powers and the keys are never copied into it. -> { was, now } or null when `folder` is not a folder.
 */
export function setFolderSetting(folder, key, value) {
  const dir = folderDir(folder)
  if (!dir) return null
  const have = readFolderSettings(dir)
  const seed = Object.fromEntries(Object.entries(appSettings()).filter(([k]) => !PERSON_ONLY_SETTINGS.has(k)))
  const cur = have ?? seed
  const was = cur[key]
  saveFolderSettings(dir, { ...cur, [key]: value })
  const settings = readFolderSettings(dir)
  for (const fn of listeners) {
    try {
      fn({ folder: String(folder), settings })
    } catch {
      /* a listener is never a reason for a change to fail */
    }
  }
  return { was, now: value }
}
