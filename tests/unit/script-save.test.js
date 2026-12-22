// A script that worked can be kept as a routine: the same program, with the header line a routine needs, runnable by name afterwards.
import { afterAll, expect, test } from 'bun:test'
import { scriptSaveTool } from '../../src/server/capability/script-save.js'
import * as routines from '../../src/server/schedules/routines.js'

const save = scriptSaveTool()
const out = (r) => JSON.parse(r.output[0].text)
afterAll(() => routines.remove('dental-leads'))

test('routine_save keeps the program as a routine with its header, approved as saved', async () => {
  const r = await save.execute({ id: 'dental-leads', what: 'count the leads', code: 'return 40 + 2' })
  expect(out(r)).toMatchObject({ ok: true, saved: 'dental-leads', when: 'by hand', what: 'count the leads' })
  const got = routines.get('dental-leads')
  expect(got.source.split('\n')[0]).toBe('// by hand — count the leads')
  expect(got.source).toContain('return 40 + 2')
  expect(routines.isApproved('dental-leads', got.source)).toBe(true)
})

test('a bad id, a schedule that is not one, or code that does not parse is refused with the reason', async () => {
  expect((await save.execute({ id: 'Bad Id', what: 'x', code: 'return 1' })).isError).toBe(true)
  expect(out(await save.execute({ id: 'ok-id', when: 'whenever', what: 'x', code: 'return 1' })).error).toMatch(
    /not a schedule/,
  )
  expect(out(await save.execute({ id: 'ok-id', what: 'x', code: 'return (' })).error).toMatch(/compile/)
})

test('a routine_run that worked says when to offer keeping it; one that failed does not', async () => {
  const { withKeepOffer } = await import('../../src/server/capability/script-save.js')
  const ok = withKeepOffer({
    name: 'routine_run',
    execute: async () => ({ output: [{ type: 'text', text: '{"ok":true,"value":3}' }], isError: false }),
  })
  const bad = withKeepOffer({
    name: 'routine_run',
    execute: async () => ({ output: [{ type: 'text', text: '{"ok":false,"error":"x"}' }], isError: true }),
  })
  expect(JSON.parse((await ok.execute()).output[0].text).keep).toMatch(/whole job is done/)
  expect(JSON.parse((await bad.execute()).output[0].text).keep).toBeUndefined()
  expect(withKeepOffer({ name: 'files_list' }).name).toBe('files_list')
})
