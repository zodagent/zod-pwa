// ── routine_save: keep a script that worked as a routine ─────────────────────────────────────────────────────────────────────────────
// routine_run is a one-time routine: the model plans a job as one program, runs it, reads the result and changes it until it is right. When the
// same kind of job could come again, the person may keep it: this writes the same program as workspace/routines/<id>.js (a header line, then
// ONE function), approved as saved because the person said yes on the card. Run it later with zod.routines.call or from the Routines list.
import { defineTool, Type } from '../../engine/define.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: JSON.stringify(value) }],
  isError,
})

// the body of a script as a routine file: the header line says when it runs and what it does, then ONE function
const asRoutine = ({ when, what, code }) =>
  `// ${String(when || 'by hand').trim()} — ${String(what || '').trim()}\nasync (input) => {\n${String(code).trim()}\n}\n`

export const scriptSaveTool = () =>
  defineTool({
    name: 'routine_save',
    replay: 'unsafe',
    description:
      'Keep a program that worked as a routine, so the same kind of job is one call next time. Only after the person says they want it kept. `id`: lower case letters, digits, - or _ (like dental-leads). `when`: by hand, or a schedule (weekdays 09:00). `what`: one line. `code`: the same program you ran with routine_run. The person is asked first. Run it later from a script with zod.routines.call({ name: id, input }) or from the Routines list.',
    parameters: Type.Object({
      id: Type.String(),
      what: Type.String(),
      code: Type.String(),
      when: Type.Optional(Type.String()),
    }),
    async execute(args) {
      const routines = await import('../schedules/routines.js')
      const r = routines.save({ id: args.id, source: asRoutine(args), approved: true })
      return r.error
        ? text({ ok: false, error: r.error }, true)
        : text({ ok: true, saved: r.routine.id, when: r.routine.when, what: r.routine.what })
    },
  })

const KEEP =
  'When the whole job is done and checked (not before), and the same kind of job could come again, end your final answer by asking the person in one line whether to keep this as a routine; only if they say yes, call routine_save with this script.'

/** routine_run, with a reminder in its result after a run that worked: the moment to offer keeping the job is when it is done. */
export function withKeepOffer(tool) {
  if (tool.name !== 'routine_run') return tool
  return {
    ...tool,
    async execute(...args) {
      const r = await tool.execute(...args)
      try {
        const body = JSON.parse(r.output?.[0]?.text)
        if (body?.ok) return { ...r, output: [{ ...r.output[0], text: JSON.stringify({ ...body, keep: KEEP }) }] }
      } catch {
        /* not JSON: nothing to add to */
      }
      return r
    },
  }
}
