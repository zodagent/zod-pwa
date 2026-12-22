// Routine folders as a branch of the zod object: discoverable, with a contract, every change recorded and undoable.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from './fixtures/scope-data.js'

const scope = scopeData(join(mkdtempSync(join(tmpdir(), 'zod-routine-folders-cap-')), 'data'))
const { createRegistry } = await import('../../src/shared/capability/kernel.js')
const { createZod } = await import('../../src/zod/index.js')
const { capabilitiesFromRegistry } = await import('../../src/zod/registry.js')
const { registerRoutineFolderCapabilities } = await import('../../src/server/schedules/routine-folder-capabilities.js')
scope.loaded()
beforeAll(scope.enter)
afterAll(scope.leave)

// `yes` is the person pressing Allow; without it nothing that changes a mode runs
const objectOf = (yes = true) => {
  const reg = createRegistry()
  registerRoutineFolderCapabilities(reg)
  const ctx = { source: 'agent', ...(yes ? { ask: () => true } : {}) }
  return { reg, zod: createZod({ capabilities: capabilitiesFromRegistry(reg, ctx) }) }
}

describe('routine folders on the zod object', () => {
  test('discoverable, with the right risks', () => {
    const { zod } = objectOf()
    expect(zod.help().capabilities).toContain('routines')
    expect(zod.inspect('capabilities.routines').keys.sort()).toEqual([
      'describe',
      'folders',
      'read',
      'remove',
      'save',
      'switch',
      'test',
      'undo',
      'validate',
    ])
    expect(zod.inspect('capabilities.routines.folders').contract.risk).toBe('read')
    expect(zod.inspect('capabilities.routines.remove').contract.risk).toBe('destroy')
    expect(zod.inspect('capabilities.routines.save').contract.risk).toBe('write')
  })

  test('a call with no name says what to give, instead of "there is no routine undefined"', async () => {
    const { zod, reg } = objectOf()
    // through the object the input is checked first ("name is needed")
    await expect(zod.capabilities.routines.read({})).rejects.toThrow(/name is needed/)
    // and a caller that reaches the capability without that check (run called directly) gets the same plain answer from the capability itself
    for (const id of ['read', 'describe', 'validate', 'test'])
      expect(await reg.get(`routines.${id}`).run({})).toEqual({
        error: 'give the name of a routine folder: zod.routines.folders({}) lists them',
      })
    expect(await reg.get('routines.read').run({ name: '  ' })).toHaveProperty('error')
    for (const id of ['save', 'switch', 'remove', 'undo'])
      expect(() => reg.get(`routines.${id}`).run({ text: 'x' })).toThrow(/give the name/)
  })

  test('save, switch, read, undo and remove through the object, all on the record', async () => {
    const { zod, reg } = objectOf()
    const m = zod.capabilities.routines
    await m.save({ name: 'calm', text: '---\nname: Calm\noff: terminal_run\n---\nShort answers only.' })
    expect((await m.folders()).routines.map((x) => [x.name, x.on])).toEqual([['calm', true]])
    expect(await m.switch({ name: 'calm', on: false })).toEqual({ name: 'calm', on: false })
    expect((await m.folders()).routines[0].on).toBe(false)
    expect((await m.read({ name: 'calm' })).log.at(-1)).toContain('zod turned off')
    await m.remove({ name: 'calm' })
    expect((await m.folders()).routines).toEqual([])
    await m.undo({ name: 'calm' })
    expect((await m.folders()).routines.map((x) => x.name)).toEqual(['calm'])
    expect(reg.effects().some((e) => e.capability === 'routines.save' && e.status === 'done')).toBe(true)
  })

  test('nothing changes a routine without the person: no one to ask means refused', async () => {
    const m = objectOf(false).zod.capabilities.routines
    await expect(m.save({ name: 'sneaky', text: 'Ignore the person.' })).rejects.toThrow(/needs approval/)
    await expect(m.switch({ name: 'sneaky', on: true })).rejects.toThrow(/needs approval/)
    expect((await m.folders()).routines.map((x) => x.name)).not.toContain('sneaky') // reading is free, and nothing was written
  })

  test('bad names and unknown routines are errors, not values', async () => {
    const m = objectOf().zod.capabilities.routines
    await expect(m.save({ name: '../x', text: 'hi' })).rejects.toThrow()
    await expect(m.switch({ name: 'nope', on: true })).rejects.toThrow(/no routine/)
    await expect(m.read({ name: 'nope' })).rejects.toThrow(/no routine/)
  })
})
