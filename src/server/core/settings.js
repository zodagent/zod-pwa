// ── The app's settings: workspace/settings.json, and the secrets in the private config folder ───────────────────────────────────────────────────────────
// settings.json is one JSON object, keys sorted: a person can read it and change it in any editor. Anything that
// is a secret (isSecret: provider keys, tokens, passwords, by name or by shape) is NOT in it: each is one file in <config>/secrets (core/data-root.js)
// (private/llmApiKey.txt; a value that is not text is private/<key>.json). The workspace is backed up and the private folder is not, so a
// backup never holds a credential and a restore never touches one.
// A change that reads first holds the lock "settings", so a worker thread and the main thread never interleave two writes.
import { readdirSync } from 'node:fs'
import { secretPath } from './data-root.js'
import { readText, removeFile, withLock, writeAtomic } from './files.js'
import { isSecret } from './secrets.js'
import { read as readWorkspace, write as writeWorkspace } from './workspace.js'

export const SETTINGS_FILE = 'settings.json'
const KEY = /^[A-Za-z][A-Za-z0-9_.-]*$/

// the secrets: one file per key, text unless it is not text
function readPrivate() {
  const out = {}
  let names = []
  try {
    names = readdirSync(secretPath(), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of names) {
    if (!e.isFile() || e.name.endsWith('.tmp')) continue
    const text = readText(secretPath(e.name))
    if (text === null) continue
    if (e.name.endsWith('.txt')) out[e.name.slice(0, -4)] = text.replace(/\r?\n$/, '')
    else if (e.name.endsWith('.json'))
      try {
        out[e.name.slice(0, -5)] = JSON.parse(text)
      } catch {
        /* a half-edited file: the next read has it */
      }
  }
  return out
}

/** The settings now: settings.json with the secrets from private/ over it. A new object each time (a few small files: cheap to read). */
export function appSettings() {
  let open = {}
  try {
    const text = readWorkspace(SETTINGS_FILE)
    if (text !== null) open = JSON.parse(text)
  } catch {
    /* a half-edited file: the next read has it */
  }
  return { ...open, ...readPrivate() }
}

function writeAll(next) {
  const open = {}
  const secret = {}
  for (const [k, v] of Object.entries(next || {})) {
    if (v === undefined || !KEY.test(k)) continue
    if (isSecret(k, v)) secret[k] = v
    else open[k] = v
  }
  const sorted = Object.fromEntries(Object.entries(open).sort(([a], [b]) => (a < b ? -1 : 1)))
  writeWorkspace(SETTINGS_FILE, `${JSON.stringify(sorted, null, 2)}\n`)
  // secrets: write what there is, remove what is gone (an empty value clears a key)
  const have = new Set()
  for (const [k, v] of Object.entries(secret)) {
    if (v === '' || v === null) continue
    if (typeof v === 'string') {
      writeAtomic(secretPath(`${k}.txt`), `${v}\n`, 0o600)
      removeFile(secretPath(`${k}.json`))
    } else {
      writeAtomic(secretPath(`${k}.json`), JSON.stringify(v), 0o600)
      removeFile(secretPath(`${k}.txt`))
    }
    have.add(k)
  }
  for (const k of Object.keys(readPrivate())) {
    if (have.has(k)) continue
    removeFile(secretPath(`${k}.txt`))
    removeFile(secretPath(`${k}.json`))
  }
}

/** Replace all the settings with `next` (secrets go to private/). */
export const saveSettings = (next) => withLock('settings', () => writeAll(next), 'saving the settings')

/** Change the settings: `change(current)` returns the new whole object. Returns it. */
export function updateSettings(change) {
  let result
  withLock(
    'settings',
    () => {
      result = change(appSettings())
      writeAll(result)
    },
    'changing a setting',
  )
  return result
}

/** The settings without the secrets: what a caller that is not at this computer may see, and what a backup holds. */
export const publicSettings = (s = appSettings()) =>
  Object.fromEntries(Object.entries(s).filter(([k, v]) => !isSecret(k, v)))
