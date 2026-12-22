import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalZod, fileCapabilities, fileStore } from '../../src/zod/host.js'

const dirs = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'zod-host-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('the local ZOD host', () => {
  test('the file store keeps values across opens', () => {
    const file = join(tmp(), 'a')
    const a = fileStore(file)
    a.set('k', 'one')
    a.set('k', 'two')
    a.close()
    const b = fileStore(file)
    expect(b.get('k')).toBe('two')
    expect(b.get('missing')).toBeUndefined()
    b.close()
  })

  test('files stay inside their folder and writing asks first', async () => {
    const root = tmp()
    const asked = []
    const files = fileCapabilities(root, (a) => {
      asked.push(a)
      return true
    })
    await files.write('notes/a.txt', 'hi')
    expect(files.read('notes/a.txt')).toBe('hi')
    expect(files.list('notes')).toEqual(['a.txt'])
    expect(() => files.read('../secret')).toThrow('outside')
    expect(() => files.read('/etc/passwd')).toThrow('outside')
    await expect(fileCapabilities(root, () => false).write('b.txt', 'x')).rejects.toThrow('not approved')
    expect(asked).toEqual(['files.write notes/a.txt'])
  })

  test('a local ZOD resumes after a restart', async () => {
    const dir = tmp()
    const a = await createLocalZod({ dir, approve: () => true })
    await a.extend('code.double', 'x => x * 2')
    a.state.n = 3
    await a.save()
    const b = await createLocalZod({ dir })
    expect(b.code.double(b.state.n)).toBe(6)
    expect(readdirSync(join(dir, 'zod')).length).toBeGreaterThan(0)
  })
})
