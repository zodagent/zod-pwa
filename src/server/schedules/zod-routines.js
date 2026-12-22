// Where the ZOD object finds the saved routines: the files for what exists, and the script runner for running one.
import * as routines from './routines.js'

export async function savedRoutines() {
  const { runRoutine } = await import('./script-routine.js')
  return {
    list: () => routines.ids().map((id) => ({ id })),
    get: (ref) => routines.get(ref),
    run: (r, opts) => runRoutine(r, opts),
  }
}
