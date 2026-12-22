// Where Zod keeps its data, in one place.
//
// Normal install: ~/.zodagent. Portable install: a `portable.flag` file sits in the app folder (or up to six folders above the
// running binary), and everything lives in a `ZodData` folder beside it, so the app and its data travel together on a USB
// drive and leave nothing behind on the computer they were plugged into. ZOD_DATA_DIR still wins over both (throwaway servers and
// tests use it).

import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { testPath } from './test-guard.js'

export const PORTABLE_FLAG = 'portable.flag'
export const PORTABLE_DATA = 'ZodData'

// The folder that holds portable.flag, or null when this is a normal install. `start` is only for tests.
export function portableRoot(start = process.execPath) {
  if (process.env.ZOD_PORTABLE_ROOT) return resolve(process.env.ZOD_PORTABLE_ROOT)
  let dir
  try {
    dir = dirname(start)
  } catch {
    return null
  }
  for (let i = 0; i < 7; i++) {
    if (existsSync(join(dir, PORTABLE_FLAG))) return dir
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

// The default data folder (before any ZOD_DATA_DIR override): ZodData beside the flag, else ~/.zodagent.
export function defaultDataDir() {
  const p = portableRoot()
  return p ? join(p, PORTABLE_DATA) : join(homedir(), '.zodagent')
}

export const dataDir = () => process.env.ZOD_DATA_DIR || defaultDataDir()

// The data folder everything below lives in. A test must name it (ZOD_DATA_DIR) and may not point it at the real one.
//   workspace/   what a person can read: chats, routines, settings.json, notifications, todos (backed up)
//   state/       small bookkeeping files the app keeps for itself: one folder per kind, readable names (backed up)
//   private/     keys and tokens, one file each; never backed up, never touched by a restore
//   locks/       who is editing what right now
export const dataFolder = () => testPath('ZOD_DATA_DIR', process.env.ZOD_DATA_DIR, defaultDataDir())

/** A file under <data>/state/<...parts>. Each part is a plain file or folder name: build it with fileName() when it came from outside. */
export const statePath = (...parts) => join(dataFolder(), 'state', ...parts)

// ── Credentials live outside the data folder ──────────────────────────────────────────────────────────────────────────────────────────
// The data folder is meant to be opened by other programs and AI agents, so nothing in it may be a credential or a decision about what may
// run. Those live in a private configuration folder that is never opened as a project, never backed up and never restored:
//   <config>/secrets/    keys, tokens, connector sign-ins      (confidentiality)
//   <config>/decisions/  run authority, routine approvals      (integrity: what a person allowed)
// <config>/. Linux ~/.config/zod (or $XDG_CONFIG_HOME/zod), macOS
// ~/Library/Application Support/Zod, Windows %APPDATA%\Zod, portable installs ZodConfig beside ZodData. ZOD_CONFIG_DIR wins. A data folder
// named by ZOD_DATA_DIR (a throwaway or a second environment) gets its own <config>/envs/<hash of its path>/ unless ZOD_CONFIG_DIR names one.
// Until an install has been migrated (its <config>/.migrated marker exists) it keeps using its old <data>/private/ folder exactly as before,
// so an existing installation never loses a credential; a new install has no private/ and goes straight to the config folder.
export function defaultConfigDir() {
  const p = portableRoot()
  if (p) return join(p, 'ZodConfig')
  if (process.platform === 'win32') return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Zod')
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Zod')
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'zod')
}

export function configRoot() {
  const explicit = process.env.ZOD_CONFIG_DIR
  if (process.env.NODE_ENV === 'test') {
    const real = resolve(defaultConfigDir())
    // a test that does not name one gets a folder beside its own data folder, so tests never share credentials or approvals
    const root = resolve(explicit || `${resolve(dataFolder())}.config`)
    if (root === real || root.startsWith(`${real}/`))
      throw new Error(`a test must not use the real Zod config directory: ${root}`)
    return root
  }
  if (explicit) return resolve(explicit)
  const main = resolve(dataFolder())
  if (main === resolve(defaultDataDir())) return defaultConfigDir()
  return join(defaultConfigDir(), 'envs', createHash('sha256').update(main).digest('hex').slice(0, 12))
}

export const configFolder = () => configRoot()
export const legacyPrivateFolder = () => join(dataFolder(), 'private')
export const MIGRATED = '.migrated'
const hasLegacySecrets = (dir) => {
  try {
    return readdirSync(dir).some((n) => n !== 'README.md')
  } catch {
    return false
  }
}
/** Whether this install still uses its old <data>/private/ folder (not yet migrated and holding something). */
export const usesLegacyPrivate = () =>
  !existsSync(join(configFolder(), MIGRATED)) && hasLegacySecrets(legacyPrivateFolder())
export const secretsFolder = () => (usesLegacyPrivate() ? legacyPrivateFolder() : join(configFolder(), 'secrets'))
export const decisionsFolder = () => (usesLegacyPrivate() ? legacyPrivateFolder() : join(configFolder(), 'decisions'))

/**
 * The agent folder: the readable text of each chat (chats/<id>.md). It is the host's runtime state, not the person's data, and it can hold
 * whatever a tool printed, so it lives in the config folder, not in the environment. An install that already has <data>/agent and no config copy
 * keeps using it; a new one goes straight to <config>/agent.
 */
export const agentFolder = () => {
  const legacy = join(dataFolder(), 'agent')
  const home = join(configFolder(), 'agent')
  return existsSync(legacy) && !existsSync(home) ? legacy : home
}

/** A file under the secrets folder: keys, tokens, connector credentials. */
export const secretPath = (...parts) => join(secretsFolder(), ...parts)
/** A file under the decisions folder: what a person allowed to run. */
export const decisionPath = (...parts) => join(decisionsFolder(), ...parts)

/**
 * The agent folder the backup takes whole: what the app keeps of each chat, chats/<id>.md (what the window shows: readable text). ZOD_AGENT_DB
 * names it for a throwaway or a test.
 */
export const piFolder = () => process.env.ZOD_AGENT_DB || agentFolder()
