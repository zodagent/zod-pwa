import { expect, test } from 'bun:test'
import { inside, scopeCall } from '../../src/client/runtime/browser-hub/scope.js'

const F = '/home/rana/Documents'

test('paths are read inside the folder; a listing with no path is the folder', () => {
  expect(inside(F, '')).toEqual({ path: F })
  expect(inside(F, 'a/b.txt')).toEqual({ path: `${F}/a/b.txt` })
  expect(inside(F, `${F}/a`)).toEqual({ path: `${F}/a` })
  expect(inside(F, 'a/../b')).toEqual({ path: `${F}/b` })
  expect(scopeCall('fs_list', {}, F).args.path).toBe(F)
  expect(scopeCall('fs_list', { path: '~' }, F).error).toContain('outside')
})

test('anything that leads outside is refused', () => {
  for (const p of ['/home/rana', '/home/rana/Documents2/x', '..', 'a/../../x', '~/.ssh', '/etc/passwd'])
    expect(inside(F, p).error).toContain('outside the folder')
  expect(scopeCall('fs_move', { from: 'a', to: '/tmp/x' }, F).error).toContain('outside')
})

test('commands start in the folder, a folder written from home keeps its form, no folder changes nothing', () => {
  expect(scopeCall('shell_run', { command: 'ls' }, F).args).toEqual({ command: 'ls', cwd: F })
  expect(scopeCall('shell_run', { command: 'ls', cwd: '/' }, F).error).toContain('outside')
  expect(inside('~/Documents', 'a')).toEqual({ path: '~/Documents/a' })
  expect(inside('~/Documents', '~/Documents/a')).toEqual({ path: '~/Documents/a' })
  expect(inside('~/Documents', '~/.ssh').error).toBeTruthy()
  expect(inside('C:\\Users\\me\\Docs', 'a').path).toBe('C:\\Users\\me\\Docs\\a')
  expect(scopeCall('fs_list', { path: '/' }, '').args).toEqual({ path: '/' })
})
