// The person's door to routine folders (/flow/zod/routines): switch, save, undo and remove, local only, and the prompt follows the switch.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from '../fixtures/scope-data.js'

const scope = scopeData(join(mkdtempSync(join(tmpdir(), 'zod-routine-folders-route-')), 'data'))
const { createCoreRoutes } = await import('../../../src/server/hub/core-routes.js')
const { activeText } = await import('../../../src/server/core/routine-folders.js')
scope.loaded()
beforeAll(scope.enter)
afterAll(scope.leave)

const handle = createCoreRoutes()
const call = async (body, remote = false) => {
  const url = new URL('http://127.0.0.1/flow/zod/routines')
  const req = new Request(url, body ? { method: 'POST', body: JSON.stringify(body) } : {})
  const r = await handle(req, url, remote)
  return { status: r.status, ...(await r.json()) }
}

test('save, switch off and on, undo and remove, and the prompt follows', async () => {
  expect((await call()).routines).toEqual([])
  await call({ op: 'save', name: 'calm', text: '---\nname: Calm\n---\nShort answers only.' })
  expect(activeText()).toContain('Short answers only.') // a routine is on until it is switched off
  const off = await call({ op: 'switch', name: 'calm', on: false })
  expect(off.routines[0].on).toBe(false)
  expect(activeText()).toBe('')
  expect((await call({ op: 'switch', name: 'calm', on: true })).routines[0].on).toBe(true)
  await call({ op: 'remove', name: 'calm' })
  expect((await call()).routines).toEqual([])
  expect((await call({ op: 'undo', name: 'calm' })).routines.map((m) => m.name)).toEqual(['calm'])
})

test('a bad name, an unknown routine or an unknown op is a plain error; a remote caller is refused', async () => {
  expect((await call({ op: 'save', name: '../x', text: 'hi' })).ok).toBe(false)
  expect((await call({ op: 'switch', name: 'nope', on: true })).ok).toBe(false)
  expect((await call({ op: 'wipe' })).status).toBe(400)
  expect((await call({ op: 'switch', name: 'calm' }, true)).status).toBe(403)
})
