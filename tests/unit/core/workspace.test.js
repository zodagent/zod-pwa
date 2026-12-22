import { expect, test } from 'bun:test'
import * as ws from '../../../src/server/core/workspace.js'

test('the workspace is plain files: written whole, read back, listed, removed', () => {
  ws.write('notes/a.md', 'hello')
  expect(ws.read('notes/a.md')).toBe('hello')
  expect(ws.list('notes')).toContain('a.md')
  ws.write('notes/a.md', 'changed')
  expect(ws.read('notes/a.md')).toBe('changed')
  ws.remove('notes/a.md')
  expect(ws.read('notes/a.md')).toBeNull()
  expect(ws.list('does-not-exist')).toEqual([])
})

test('a path outside the workspace is refused', () => {
  for (const bad of ['../x.md', '/etc/passwd', '', 'a/../../x'])
    expect(() => ws.write(bad, 'x')).toThrow('not a path inside the workspace')
})
