// Write the routines that come with Zod into workspace/routines/ (only the ones whose folder is missing: a routine the person edited or deleted is
// never put back, and a built-in with code stays unapproved until the person allows it).
import { BUILTIN_ROUTINES } from '../../zod/builtin-routines.js'
import * as workspace from './workspace.js'

export function seedBuiltinRoutines() {
  const wrote = []
  for (const [name, files] of Object.entries(BUILTIN_ROUTINES)) {
    if (workspace.list(`routines/${name}`).length || workspace.read(`routines/${name}/CONTEXT.md`) != null) continue
    for (const [file, text] of Object.entries(files)) workspace.write(`routines/${name}/${file}`, text)
    workspace.write(`routines/${name}.off`, '') // they come switched off: the person turns one on
    wrote.push(name)
  }
  return wrote
}
