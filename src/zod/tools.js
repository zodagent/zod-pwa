// The ZOD object as the agent loop sees it. pi-durable already owns the loop (durability, approval, replay), so this is the
// "embedded operation" of the one-object model: the loop does not start a second loop, it gets the object to inspect.
// capability_inspect is read-only. Acting stays with routine_run (planned, approved as a list, run through the kernel).
import { defineTool, Type } from '../engine/define.js'
import { otherPrograms } from '../server/agent/files-tools.js'
import { registry } from '../server/capability/bridge.js'
import { listRoutineFiles, ownerDir } from '../server/core/routine-files.js'
import { createZod } from './index.js'
import { capabilitiesFromRegistry } from './registry.js'
import { routinesAsCode } from './routines.js'

const INSTRUCTIONS_IN_APP = `You are operating ZOD. This object is your environment. Look with capability_inspect, act with routine_run (zod.<family>.<name>(args)). Add a new ability by saving a routine with routine_save: it is sandboxed and the person is asked first. Verify results by reading them back.`

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})

/** The object for one look: its capabilities are whatever the registry holds right now. */
const zodObject = async (reg, routines, ready) => {
  try {
    await ready?.()
  } catch {
    /* the object is still there with what is registered */
  }
  const zod = createZod({
    capabilities: capabilitiesFromRegistry(reg),
    instructions: `${INSTRUCTIONS_IN_APP}`,
    describe: () => ({
      host: {
        name: 'Zod',
        provides: [
          'the agent loop and tool calls',
          'durable conversations and resume',
          'compaction',
          'approval hook (beforeTool)',
          'tools: files_list, files_read, routine_run, routine_save',
        ],
      },
      folders: [
        'workspace/: chats, routines, runs, projects.json, settings.json (read and edit)',
        'state/: bookkeeping (read only)',
        'routines/: every routine, the ones that ship with Zod too',
      ],
      programs: [
        ...listRoutineFiles().map((s) => ({
          name: `${s.name}.js`,
          kind: 'routine',
          run: 'routine_run (JavaScript, sandboxed, has the zod global)',
          doc: s.doc,
        })),
        ...otherPrograms(ownerDir()).map((p) => ({ name: p.name, kind: 'program', run: p.run, doc: p.what })),
      ],
      limits: [
        'writes and commands ask first unless Auto mode is on',
        "credentials, approvals and Pi's own store are outside this folder and cannot be read from it",
        'an effects: line in a program is a declaration; the host enforces permissions',
      ],
    }),
    // the app's process is privileged: model-written source never runs in it. New abilities are saved as routines, which run
    // in the script sandbox and ask the person first.
    execute: () => {
      throw new Error(
        'the app runs programs with routine_run (sandboxed); the object does not run source in this process',
      )
    },
    compile: () => {
      throw new Error(
        'extend is not available here: save the program with routine_save (sandboxed, and you are asked first)',
      )
    },
  })
  try {
    if (routines) zod.code.routines = { ...zod.code.routines, ...routinesAsCode(await routines()) } // the saved routines, beside the ones that ship with Zod
  } catch {
    /* routines are not readable right now: the object is still there without them */
  }
  return zod
}

/** @param {{ routines?: () => Promise<Parameters<typeof routinesAsCode>[0]> | Parameters<typeof routinesAsCode>[0], ready?: () => Promise<void> }} [opts] where the saved routines come from, and what makes the registry complete first */
export function zodTools(reg = registry, { routines, ready } = {}) {
  return [
    defineTool({
      name: 'capability_inspect',
      replay: 'safe',
      description:
        "Look at the zod object before using it. No path: the instructions and what is in it. A path like 'capabilities.files': what it is and its keys. With source:true, the real code behind a function. Read-only; act with routine_run, and add a new ability by saving a routine (routine_save).",
      parameters: Type.Object({ path: Type.Optional(Type.String()), source: Type.Optional(Type.Boolean()) }),
      async execute({ path, source }) {
        const zod = await zodObject(reg, routines, ready)
        const p = String(path || '').replace(/^zod\./, '')
        if (!p) return text(zod.help())
        const found = zod.inspect(p)
        // not an error: the answer is information, and an error would reach the agent as a bare "the call failed"
        if (found.type === 'undefined')
          return text({ exists: false, path: p, error: `zod.${p} does not exist`, has: zod.help() })
        return text(source ? { ...found, source: zod.source(p) } : found)
      },
    }),
  ]
}
