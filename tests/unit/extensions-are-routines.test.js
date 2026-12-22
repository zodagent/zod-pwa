// Extensions are routines: saving one writes a routine folder (CONTEXT.md and run.js), the list reads them back, and undo works.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from './fixtures/scope-data.js'

const scope = scopeData(join(mkdtempSync(join(tmpdir(), 'zod-ext-routines-')), 'data'))
const ext = await import('../../src/zod/extensions.js')
const modes = await import('../../src/server/core/routine-folders.js')
const workspace = await import('../../src/server/core/workspace.js')
scope.loaded()
beforeAll(scope.enter)
afterAll(scope.leave)

test('an extension is a routine folder: run.js is the program, CONTEXT.md names it', () => {
  const seen = []
  const saved = ext.saveExtension(
    {
      id: 'stock_value',
      source: 'return (input.qty || 0) * 2',
      name: 'Stock value',
      desc: 'Doubles a quantity',
      by: 'zod',
    },
    { patch: (p) => seen.push(p) },
  )
  expect(saved).toMatchObject({ id: 'stock_value', name: 'Stock value', by: 'zod', rev: 1 })
  expect(workspace.read('routines/stock_value/run.js')).toContain('input.qty')
  expect(workspace.read('routines/stock_value/CONTEXT.md')).toContain('name: Stock value')
  expect(ext.listExtensions().map((e) => e.id)).toEqual(['stock_value'])
  expect(seen[0].extensions).toHaveLength(1)
  expect(modes.listFolders().map((m) => m.name)).toContain('stock_value')
})

test('saving again bumps the revision, keeps the routine header it already had, and a change can be undone', () => {
  modes.saveFolder(
    'stock_value',
    '---\nname: Stock value\ndesc: d\nhooks: prompt.submit\nrev: 1\n---\nwords of the routine',
  )
  const again = ext.saveExtension({ id: 'stock_value', source: 'return 7' })
  expect(again.rev).toBe(2)
  expect(modes.readFolder('stock_value').hooks).toEqual(['prompt.submit'])
  expect(modes.readFolder('stock_value').body).toBe('words of the routine')
  modes.undoFolder('stock_value') // run.js back
  modes.undoFolder('stock_value') // CONTEXT.md back
  expect(workspace.read('routines/stock_value/run.js')).toContain('input.qty')
})

test('a bad id or a program that does not parse is refused and leaves nothing behind', () => {
  expect(() => ext.saveExtension({ id: 'Bad-Id', source: 'return 1' })).toThrow(/lower_snake_case/)
  expect(() => ext.saveExtension({ id: 'oops', source: 'return (' })).toThrow()
  expect(ext.listExtensions().map((e) => e.id)).not.toContain('oops')
  expect(modes.readFolder('oops')).toBeNull()
})
