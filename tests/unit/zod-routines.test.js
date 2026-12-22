import { describe, expect, test } from 'bun:test'
import { createZod } from '../../src/zod/index.js'
import { routinesAsCode } from '../../src/zod/routines.js'

const files = {
  'chase-orders': {
    id: 'chase-orders',
    what: 'draft a chase for each',
    source: '// daily 09:00 — draft a chase for each\nasync () => 7',
  },
  'second-chase': { id: 'second-chase', what: 'again', source: '// by hand — again\nasync () => 8' },
  broken: { id: 'broken', error: 'the first line must be a comment', source: 'nope' },
}
const store = (run) => ({ list: () => Object.keys(files).map((id) => ({ id })), get: (r) => files[r], run })

describe('routines as functions on the object', () => {
  test('a routine is a function whose source is its file', async () => {
    const seen = []
    const run = async (routine, opts) => {
      seen.push({ id: routine.id, ...opts })
      return { ok: true, value: routine.id === 'chase-orders' ? 7 : 8 }
    }
    const zod = createZod({})
    zod.code.routines = routinesAsCode(store(run))
    expect(Object.keys(zod.code.routines)).toEqual(['chase_orders', 'second_chase']) // the file with no valid header is not a routine
    expect(zod.source('code.routines.chase_orders')).toBe(files['chase-orders'].source)
    expect(zod.code.routines.chase_orders.doc).toContain('draft a chase')
    expect(await zod.code.routines.chase_orders({ days: 30 })).toBe(7)
    expect(seen).toEqual([{ id: 'chase-orders', input: { days: 30 } }])
  })

  test('a routine that waits for approval throws and says which', async () => {
    const run = async () => ({ ok: false, error: '1 change needs approval', needsApproval: ['send mail'] })
    const fns = routinesAsCode(store(run))
    await expect(fns.chase_orders()).rejects.toMatchObject({
      message: '1 change needs approval',
      needsApproval: ['send mail'],
    })
  })
})
