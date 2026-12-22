// ── routines/: what Zod can do beyond its few tools, as plain JavaScript files ─────────────────────────────────────────────────────────
// A routine is one function per file; its first line says when it runs and what it does (`// weekdays 09:00 — …`, or `// by hand — …` for
// one that only runs when asked). Two folders are read: the routines that ship with Zod (src/zod/routines) and the owner's own,
// <data>/workspace/routines. A file of the same name in the owner's folder replaces the shipped one.
// The model lists the folder, reads what it needs and runs it with routine_run; nothing here runs anything.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseHeader, ROUTINE_ID } from '../../shared/routine.js'
import { dataFolder } from './data-root.js'

export const shippedDir = () => fileURLToPath(new URL('../../zod/routines/', import.meta.url))
export const ownerDir = () => join(dataFolder(), 'workspace', 'routines')

/** What a routine does: the part of its first line after the dash (or the whole first comment line when it has no `when —`). */
const docOf = (source) => parseHeader(source).what || /^\/\/\s*(.+)$/m.exec(source)?.[1]?.trim() || ''

/** The routines in these folders, a later folder's file replacing an earlier one of the same name: [{ name, source, doc, own }]. */
export function routinesFrom(...dirs) {
  const byName = new Map()
  dirs.forEach((dir, i) => {
    if (!existsSync(dir)) return
    for (const file of readdirSync(dir).sort()) {
      const name = file.replace(/\.js$/, '')
      if (!file.endsWith('.js') || !ROUTINE_ID.test(name)) continue
      const source = readFileSync(join(dir, file), 'utf8')
      byName.set(name, { name, source, doc: docOf(source), own: i > 0 })
    }
  })
  return [...byName.values()]
}

/** Every routine file: the shipped ones, then the owner's over them. */
export const listRoutineFiles = (own = ownerDir()) => routinesFrom(shippedDir(), own)

/** One routine file by name, or null. */
export const readRoutineFile = (name, own = ownerDir()) => listRoutineFiles(own).find((s) => s.name === name) || null
