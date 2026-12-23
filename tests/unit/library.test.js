import { expect, test } from 'bun:test'
import { createLibrary } from '../../src/client/runtime/browser-hub/library.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { fuzzy, fuzzyScore } from '../../src/shared/fuzzy.js'

const tree = {
  path: '/w',
  entries: [
    { name: 'readme.md', path: '/w/readme.md', type: 'file' },
    { name: 'server_config.js', path: '/w/src/server_config.js', type: 'file' },
  ],
}
const link = {
  paired: () => true,
  call: async (name, a) =>
    name === 'fs_list' ? { ok: true, text: JSON.stringify(tree) } : { ok: true, text: `content of ${a.path}` },
}
const make = () =>
  createLibrary({ files: createFileStore(memoryAdapter()), link, getSettings: () => ({ workFolder: '/w' }) })

test('fuzzy: letters in order match, others do not, better matches come first', () => {
  expect(fuzzyScore('scf', 'server_config.js')).toBeGreaterThan(0)
  expect(fuzzyScore('xyz', 'server_config.js')).toBe(0)
  expect(fuzzy('rd', ['readme.md', 'zzz', 'red'], (x) => x)).toEqual(['red', 'readme.md'])
})

test('skills, agents and folder files are found by fuzzy search', async () => {
  const lib = make()
  const names = (await lib.mentions('rev')).map((i) => `${i.kind}:${i.name}`)
  expect(names.some((n) => n.endsWith(':reviewer'))).toBe(true)
  expect((await lib.mentions('scfg')).some((i) => i.kind === 'file' && /server_config/.test(i.name))).toBe(true)
})

test('@[skill] and @[file] become text for the model, @[agent] a role and its tools', async () => {
  const lib = make()
  const s = await lib.expand('do @[summarize] on @[readme.md]')
  expect(s.context).toContain('content of /w/readme.md')
  expect(s.persona).toBe('')
  const a = await lib.expand('@[reviewer] look')
  expect(a.persona.length).toBeGreaterThan(0)
  expect(a.only).toEqual(['fs_read', 'fs_list'])
})
