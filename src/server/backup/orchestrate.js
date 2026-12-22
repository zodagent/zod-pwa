// Backup v3 orchestration. The state and files helpers own their formats; this module decides what is captured,
// preflights a whole restore before the first write.

import { isBusy } from '../../engine/busy.js'
import { preflightAgentSnapshot, restoreAgentSnapshot, snapshotAgentStorage } from '../agent/agent-folder.js'
import { preflightFiles, restorePreflightedFiles, snapshotFiles, takeLeftOut } from './files.js'
import { assertNoCredentials, holdsCredential } from './state.js'

export const BACKUP_FORMAT = 'zod-backup'
export const BACKUP_VERSION = 4
const RESTART_REQUIRED = 'Restart Zod to finish restoring; no task was run or resumed by the restore.'

const errorText = (error) => String(error?.message || error)
async function capture(warnings, label, read) {
  try {
    return await read()
  } catch (error) {
    warnings.push(`${label} could not be read: ${errorText(error)}`)
    return null
  }
}

function sectionObject(value, label) {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} is not an object`)
  return value
}

function planPlugins(own, warnings) {
  const restorers = []
  for (const [id, payload] of Object.entries(sectionObject(own, 'the plugin section'))) {
    assertNoCredentials(payload, `the data of plugin "${id}"`)
    // no part of Zod keeps data of its own any more: a section from an older backup is named, not restored
    warnings.push(`"${id}" is not a part of this version of Zod, so its data was not restored`)
  }
  return restorers
}

async function restorePlugins(restorers) {
  for (const { payload, restore } of restorers) await restore(payload)
  return restorers.map(({ id }) => id)
}

function finished(summary, warnings) {
  return {
    ...summary,
    warnings,
    restartRequired: true,
    restartMessage: RESTART_REQUIRED,
  }
}

function sharedRestoreWarnings(data, warnings) {
  if (data.complete === false && data.pluginErrors)
    warnings.push(`this backup was incomplete when it was made: ${Object.keys(data.pluginErrors).join(', ')}`)
}

const LEFT_OUT = (name) =>
  `${name} was left out of the backup: a key or password is written in it. Take it out of that file and the next backup carries it.`

/** The chats and agent files, without any that hold a credential: those are named in the warnings, and everything else is backed up. */
function withoutCredentialFiles(durable, warnings) {
  if (!durable) return durable
  const files = {}
  for (const [name, text] of Object.entries(durable.files)) {
    if (holdsCredential(text)) warnings.push(LEFT_OUT(name))
    else files[name] = text
  }
  return { ...durable, files }
}

export async function buildV3Backup() {
  const warnings = []
  const durable = withoutCredentialFiles(
    await capture(warnings, 'the chats and agent folder', async () =>
      preflightAgentSnapshot(await snapshotAgentStorage()),
    ),
    warnings,
  )
  const files = await capture(warnings, 'the workspace, the state and the attachments and checkpoints', () =>
    snapshotFiles(),
  )
  for (const name of takeLeftOut()) warnings.push(LEFT_OUT(name))

  const plugins = {}
  const pluginErrors = {}

  const backup = {
    app: 'zod-agent',
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    at: new Date().toISOString(),
    complete: false,
    durable,
    files,
    plugins,
    ...(Object.keys(pluginErrors).length ? { pluginErrors } : {}),
    notes: [
      'No credentials are in this file: provider keys, tokens and MCP credentials live in the private config folder, outside the data folder, which is never backed up, and a restore never touches it. The keys already on the install stay.',
      'The chats are in a separate envelope of their own files. Restore never starts a run, resumes a task or runs a routine. Routines (workspace/routines) are files in the workspace folder, which is included, and each run of one is a chat of its own; a restored routine runs on the clock only after you approve it again.',
      'The workspace folder (settings.json, notifications, to-do lists, chats, routines, agents) and the state folder are included whole, and restore replaces them whole. Approvals of routines and run authority are in private/, so a restored routine is approved again by you.',
      'Plugin code folders are not copied. Plugin-owned data is included through its backup hook.',
      RESTART_REQUIRED,
    ],
  }
  // A final refusal covers credential-shaped content in serialized JSON, plugin payloads and fields a section scrubber does not own.
  assertNoCredentials(backup, 'the backup')
  assertNoCredentials(warnings, 'the backup warnings')
  backup.complete = warnings.length === 0
  return { ok: true, backup, warnings }
}

function preflightV3(data) {
  assertNoCredentials(data, 'the backup')
  const durable = preflightAgentSnapshot(data.durable)
  if (isBusy()) throw new Error('work is running and the backup cannot be restored under it')
  const files = preflightFiles(data.files)
  return { durable, files }
}

export async function restoreV3Backup(data, warnings) {
  sharedRestoreWarnings(data, warnings)
  // Nothing above this line writes. Plugin hooks have no preflight contract, so their availability and payloads are
  // checked here and their writes begin only after every database, durable, file envelope has passed.
  const checked = preflightV3(data)
  const plugins = await restorePlugins(planPlugins(data.plugins, warnings))
  const durable = await restoreAgentSnapshot(checked.durable)
  const files = restorePreflightedFiles(checked.files)
  return finished(
    {
      plugins,
      durable,
      files,
    },
    warnings,
  )
}
