// ── Routine folders, as capabilities of the zod object ───────────────────────────────────────────────────────────────────────────────────
// Routine folders are kept by core/routine-folders.js (workspace/routines/<name>/CONTEXT.md); this only says, in the registry, what can be done with them, so
// the object lists it (zod.capabilities.routines.*), a script calls it (zod.routines.folders({})) and the kernel validates and records it.
// Reading is free. Anything that changes a routine asks the person with a plain sentence (saving one changes what the model is told),
// and every change is snapshotted and logged by routine-folders.js, so `undo` is always there.
import { defineCapability } from '../../shared/capability/kernel.js'
import { registry } from '../capability/bridge.js'
import { folderLog, readFolder, removeFolder, saveFolder, setOn, undoFolder } from '../core/routine-folders.js'
import { describeFolder, foldersView, registerRoutineTools, testFolder, validateFolder } from './routine-hooks.js'

const by = 'zod'
/** A call with no name (zod.routines.read({})) used to fail with "there is no routine undefined": say what to give instead. */
const noName = (a) =>
  String(a?.name ?? '').trim()
    ? null
    : { error: 'give the name of a routine folder: zod.routines.folders({}) lists them' }
const need = (a) => {
  const e = noName(a)
  if (e) throw new Error(e.error)
}
const folderCapabilities = () => [
  defineCapability({
    id: 'routines.folders',
    summary:
      'The routine folders there are (name, title, when it fits, when it runs, tools it turns off) and which are on.',
    input: {},
    risk: 'read',
    run: () => foldersView(),
  }),
  defineCapability({
    id: 'routines.read',
    summary: "One routine folder's CONTEXT.md, and the last lines of its log.",
    input: { name: 'string' },
    risk: 'read',
    run: (a) => {
      const e = noName(a)
      if (e) return e
      const m = readFolder(a.name)
      if (!m) throw new Error(`there is no routine ${a.name}`)
      return { name: m.name, text: m.text, on: m.on, log: folderLog(a.name, 20) }
    },
  }),
  defineCapability({
    id: 'routines.save',
    summary:
      'Write one file of a routine folder (CONTEXT.md, hooks.js, run.js, tests.json). Snapshotted; code is approved by the person before it runs.',
    input: { name: 'string', text: 'string', file: 'string?' },
    risk: 'write',
    confirm: (a) =>
      `Save ${a.file || 'CONTEXT.md'} of the routine "${a.name}" (it changes what Zod is told or runs while the routine is on)`,
    run: (a) => {
      need(a)
      return {
        saved: saveFolder(a.name, a.text, { by, file: a.file || 'CONTEXT.md' }).name,
        file: a.file || 'CONTEXT.md',
        note: 'code is approved by the person in the Routines list before it runs',
      }
    },
  }),
  defineCapability({
    id: 'routines.switch',
    summary: 'Turn a routine folder on or off.',
    input: { name: 'string', on: 'boolean' },
    risk: 'write',
    confirm: (a) => `Turn ${a.on ? 'on' : 'off'} the routine "${a.name}"`,
    run: (a) => {
      need(a)
      const r = setOn(a.name, a.on !== false, { by })
      registerRoutineTools(registry)
      return r
    },
  }),
  defineCapability({
    id: 'routines.remove',
    summary: 'Remove a routine folder (routines.undo brings it back).',
    input: { name: 'string' },
    risk: 'destroy',
    confirm: (a) => `Remove the routine "${a.name}"`,
    run: (a) => {
      need(a)
      return removeFolder(a.name, { by })
    },
  }),
  defineCapability({
    id: 'routines.undo',
    summary: 'Put a routine folder back as it was before its last change.',
    input: { name: 'string' },
    risk: 'write',
    confirm: (a) => `Undo the last change to the routine "${a.name}"`,
    run: (a) => {
      need(a)
      return undoFolder(a.name, { by })
    },
  }),
  defineCapability({
    id: 'routines.describe',
    summary: 'What a routine would do if its code were approved: events, commands, tools, zod calls, and problems.',
    input: { name: 'string' },
    risk: 'read',
    run: (a) => noName(a) || describeFolder(a.name),
  }),
  defineCapability({
    id: 'routines.validate',
    summary: 'What is wrong with a routine, in plain words (an empty list means nothing).',
    input: { name: 'string' },
    risk: 'read',
    run: (a) => noName(a) || { problems: validateFolder(a.name) },
  }),
  defineCapability({
    id: 'routines.test',
    summary: "Run a routine's tests.json cases against its hooks.js (read-only, no model).",
    input: { name: 'string' },
    risk: 'read',
    run: (a) => noName(a) || testFolder(a.name),
  }),
]

/** Add what is not there yet; never replace a registration. */
export function registerRoutineFolderCapabilities(reg = registry) {
  for (const cap of folderCapabilities()) if (!reg.get(cap.id)) reg.add(cap)
}
