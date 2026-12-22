// Every tool in front of the model, declared: a risk, an id, a place in the registry and a card for every call.
import { expect, test } from 'bun:test'
import { coreTools, extraApprovalFor } from '../../src/server/agent/core-tools.js'
import { setPolicy } from '../../src/server/agent/tool-policy.js'
import { GOVERNED, registry } from '../../src/server/capability/bridge.js'
import { annotationsFor, DECLARED_ALL, declarationOf, governTools } from '../../src/server/capability/declared.js'
import { DECLARED } from '../../src/server/capability/families.js'

test('every tool Zod builds is declared (here or by the terminal family), and nothing declared is stale', () => {
  const names = coreTools().map((t) => t.name)
  const known = new Set([...Object.keys(DECLARED), ...Object.keys(DECLARED_ALL)])
  expect(names.filter((n) => !known.has(n))).toEqual([])
  expect([...Object.keys(DECLARED_ALL)].filter((n) => !names.includes(n))).toEqual([])
  expect(names.length).toBeGreaterThanOrEqual(10)
})

test('governing the list gives every tool a registry entry and is safe to do twice', () => {
  const once = governTools(coreTools())
  const twice = governTools(once)
  expect(twice.map((t) => t.name)).toEqual(once.map((t) => t.name))
  for (const t of once) {
    expect(t[GOVERNED]).toBeTruthy()
    expect(registry.list().some((c) => c.tool === t.name)).toBe(true)
  }
})

test('risks: reads run free, a write or a command asks, and the setting of the person wins', async () => {
  expect(declarationOf({ name: 'files_read' })).toMatchObject({ risk: 'read', declared: true })
  expect(declarationOf({ name: 'files_write' })).toMatchObject({ risk: 'write', declared: true })
  expect(annotationsFor({ name: 'files_read' })).toMatchObject({ readOnlyHint: true })
  expect(await extraApprovalFor('terminal_run', { command: 'ls' })).toBe('')
  expect(await extraApprovalFor('terminal_run', { command: 'rm -rf build' })).toContain('rm -rf build')
  setPolicy({ files_read: 'off' })
  expect(registry.list().find((c) => c.tool === 'files_read')).toBeTruthy()
  setPolicy({ files_read: '' })
})
