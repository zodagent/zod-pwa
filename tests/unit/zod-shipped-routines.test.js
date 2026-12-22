import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalZod } from '../../src/zod/host.js'

const root = mkdtempSync(join(tmpdir(), 'zod-routines-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const put = (p, text) => {
  mkdirSync(join(root, p.split('/').slice(0, -1).join('/') || '.'), { recursive: true })
  writeFileSync(join(root, p), text)
}
const make = () => createLocalZod({ dir: join(root, '.zod'), root, approve: () => true })

test('the shipped routines appear as code.routines.*, readable, with a one-line doc each', async () => {
  const zod = await make()
  expect(Object.keys(zod.code.routines).sort()).toEqual(['check', 'version'])
  expect(zod.inspect('code.routines.version').doc).toContain('nothing is lost')
  expect(zod.source('code.routines.version')).toContain('.history/')
})

test('version keeps every old text, and undo, redo and restore never lose one', async () => {
  put('doc.md', 'first')
  const zod = await make()
  const v = zod.code.routines.version
  await v('write', 'doc.md', 'second')
  await v('write', 'doc.md', 'third')
  const read = () => readFileSync(join(root, 'doc.md'), 'utf8')
  expect(read()).toBe('third')
  await v('undo', 'doc.md')
  expect(read()).toBe('second')
  await v('undo', 'doc.md')
  expect(read()).toBe('first')
  await expect(v('undo', 'doc.md')).rejects.toThrow('nothing earlier')
  await v('redo', 'doc.md')
  expect(read()).toBe('second')
  // a change made outside is kept before a restore replaces it
  writeFileSync(join(root, 'doc.md'), 'edited by hand')
  await v('restore', 'doc.md', 1)
  expect(read()).toBe('first')
  const all = (await v('list', 'doc.md')).versions.map((x) =>
    readFileSync(join(root, `.history/doc.md/${x.n}.txt`), 'utf8'),
  )
  expect(all).toContain('edited by hand')
  expect(all).toContain('third')
})

test("the owner's own routine of the same name replaces the shipped one", async () => {
  put('routines/version.js', '// by hand — mine\nasync () => "mine"')
  const zod = await make()
  expect(await zod.code.routines.version('x')).toBe('mine')
  expect(zod.inspect('code.routines.version').doc).toBe('mine')
})

test('check proves a claim about a file with the actual value, and fails loudly when it is not so', async () => {
  const zod = await make()
  writeFileSync(join(root, 'settings.json'), JSON.stringify({ colorTheme: 'forest', nested: { on: true } }))
  const good = await zod.code.routines.check({
    file: 'settings.json',
    exists: true,
    json: { colorTheme: 'forest', 'nested.on': true },
  })
  expect(good.ok).toBe(true)
  expect(good.results.map((r) => r.actual)).toEqual([
    '27 characters'.replace('27', String(JSON.stringify({ colorTheme: 'forest', nested: { on: true } }).length)),
    '"forest"',
    'true',
  ])
  const bad = await zod.code.routines.check([
    { file: 'settings.json', json: { colorTheme: 'forrest' } },
    { file: 'nope.md', exists: true },
  ])
  expect(bad.ok).toBe(false)
  expect(bad.results.map((r) => [r.ok, r.actual])).toEqual([
    [false, '"forest"'],
    [false, 'missing'],
  ])
  expect((await zod.code.routines.check({ file: 'settings.json' })).ok).toBe(false) // nothing was claimed: nothing is proved
})
