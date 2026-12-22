import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Routines and Connectors start with Zod and are called directly.
const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-routines-')), 'data')
await import('../../../src/server/core/settings.js')
const host = await import('../../../src/server/hub/host.js')

test('the parts start once, in this thread', async () => {
  await host.startParts()
  await host.startParts()
  const { connectorHooks } = await import('../../../src/server/connectors/server.js')
  expect(typeof connectorHooks.api).toBe('function')
  expect(typeof connectorHooks.approvalFor).toBe('function')
})

test('the routines route answers', async () => {
  const { routinesApi } = await import('../../../src/server/schedules/server.js')
  const s = await routinesApi(['op'], 'POST', { op: 'frobnicate' }, {})
  expect(s.status).toBe(400)
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
