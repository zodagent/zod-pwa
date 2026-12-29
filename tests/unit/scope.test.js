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

import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { fromMarkdown } from '../../src/shared/chat-markdown.js'

test('a chat sent with a folder is saved with that folder and its project name', async () => {
  const files = createFileStore(memoryAdapter())
  const hub = createBrowserHub({ files, fetchImpl: async () => new Response('data: [DONE]\n\n') })
  await hub.handle(
    'POST',
    '/api/state',
    '',
    JSON.stringify({ settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm', llmApiKey: 'k-key-key-key-key' } }),
  )
  await hub.handle(
    'POST',
    '/api/chat',
    '',
    JSON.stringify({ runId: 'c1', prompt: 'hi', folder: '/home/rana/Documents' }),
  )
  await new Promise((r) => setTimeout(r, 200))
  const run = fromMarkdown((await files.read('chats/c1.md')) || '')
  expect(run.folder).toBe('/home/rana/Documents')
  expect(run.project).toBe('Documents')
})

test('the refusal says how to go on: move the chat or start a new one there, not copy files', () => {
  const e = inside(F, '/home/rana/Downloads').error
  expect(e).toContain('chat_manage')
  expect(e).toContain('"move"')
  expect(e).toContain('do not ask them to copy')
})
