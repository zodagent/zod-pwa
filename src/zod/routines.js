// Routines as functions on the ZOD object: zod.code.routines.<name>(input) runs the routine's file with no model, and
// zod.source('code.routines.<name>') is the file itself (a routine IS one function). The app keeps, approves and records them
// (server/schedules/routines.js); this only gives them the one shape the rest of the object has.

const snake = (id) => String(id).replace(/[^a-z0-9]+/g, '_')

/**
 * @param {{ list: () => { id: string }[], get: (ref: string) => any, run: (routine: any, opts: { input?: any }) => Promise<any> }} store
 */
export function routinesAsCode({ list, get, run }) {
  const out = {}
  for (const { id } of list()) {
    const routine = get(id)
    if (!routine || routine.error) continue // a file whose first line is not "<when> — <what>" is not a routine yet
    const call = async (input) => {
      const r = await run(routine, { input })
      if (!r.ok) throw Object.assign(new Error(r.error || `${id} failed`), { needsApproval: r.needsApproval })
      return r.value
    }
    call.doc = `${routine.what} [routine ${id}, runs with no model]`
    call.script = routine.source
    out[snake(id)] = call
  }
  return out
}
