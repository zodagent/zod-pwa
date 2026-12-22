import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createFiles,
  readChats,
  readHistory,
  readNotifications,
  readRoutines,
  readSettings,
} from '../../src/client/three/zodFiles.js'
import { piFolder } from '../../src/server/core/data-root.js'
import { filesRoute } from '../../src/server/hub/files-api.js'
import { toMarkdown } from '../../src/shared/chat-markdown.js'

const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB }
let base
let files
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'zod-canvas-files-'))
  // the chats live in the agent folder: this test's own, not the shared one every other test in this process writes into
  process.env.ZOD_AGENT_DB = join(base, 'agent')
  // the canvas talks to the files API: here the API answers in-process, over the same temp folder the test fills
  files = createFiles((url, init = {}) => {
    const rel = decodeURIComponent(String(url).replace(/^.*\/api\/files\//, ''))
    return filesRoute(new Request(`http://local.test${url}`, init), rel, { base })
  })
  // the chats are kept in Pi's folder (core/chat-store.js), everything else in the data folder
  const put = (rel, text) => {
    const at = rel.startsWith('chats/') ? join(piFolder(), rel) : join(base, rel)
    mkdirSync(join(at, '..'), { recursive: true })
    writeFileSync(at, text)
  }
  put('workspace/settings.json', JSON.stringify({ appearance: 'dark', llmModel: 'm1', planMode: false }))
  put('chats/b.md', toMarkdown({ id: 'b', title: 'Second', createdAt: 2000, messages: [{ role: 'user', text: 'hi' }] }))
  put(
    'chats/a.md',
    toMarkdown({
      id: 'a',
      title: 'First',
      createdAt: 1000,
      messages: [
        { role: 'user', text: 'late orders' },
        { role: 'assistant', text: 'Three.' },
      ],
    }),
  )
  put('workspace/notifications/n1.json', JSON.stringify({ id: 'n1', title: 'Older', at: 1, body: 'body 1' }))
  put('workspace/notifications/n2.json', JSON.stringify({ id: 'n2', title: 'Newer', at: 2, body: 'body 2' }))
  put('workspace/routines/late-orders.js', '// weekdays 09:00 — list late orders\nasync () => 1\n')
  put('workspace/routines/paused.js', '// daily 08:00 — nothing\nasync () => 2\n')
  put('workspace/routines/paused.off', '')
  put(
    'state/routines/late-orders.json',
    JSON.stringify({
      runs: [
        {
          startedAt: '2026-12-02T09:00:00.000Z',
          finishedAt: '2026-12-02T09:00:01.000Z',
          status: 'error',
          error: 'boom',
          session: 'routine-late-orders-b',
        },
        {
          startedAt: '2026-12-01T09:00:00.000Z',
          finishedAt: '2026-12-01T09:00:01.000Z',
          status: 'ok',
          result: 3,
          session: 'routine-late-orders-a',
        },
      ],
    }),
  )
})
afterAll(() => {
  if (was.ZOD_AGENT_DB === undefined) delete process.env.ZOD_AGENT_DB
  else process.env.ZOD_AGENT_DB = was.ZOD_AGENT_DB
  rmSync(base, { recursive: true, force: true })
})

test('settings, chats and notifications are read from their files', async () => {
  expect(await readSettings(files)).toEqual({ appearance: 'dark', llmModel: 'm1', planMode: false })
  const chats = await readChats(files)
  expect(chats.map((c) => c.id)).toEqual(['a', 'b'])
  expect(chats[0].messages.map((m) => m.text)).toEqual(['late orders', 'Three.'])
  const notes = await readNotifications(files)
  expect(notes.map((n) => [n.id, n.body])).toEqual([
    ['n2', 'body 2'],
    ['n1', 'body 1'],
  ])
})

test('routines come from their .js files, the .off marker and the runs they left in state/routines', async () => {
  const list = await readRoutines(files)
  expect(list.map((r) => r.id)).toEqual(['late-orders', 'paused'])
  const late = list[0]
  expect(late).toMatchObject({
    what: 'list late orders',
    enabled: true,
    status: 'error',
    lastRunAt: '2026-12-02T09:00:00.000Z',
  })
  expect(late.nextRunAt).toBeTruthy()
  expect(list[1]).toMatchObject({ enabled: false, nextRunAt: null, status: 'idle' })
  const hist = await readHistory(files, 'late-orders')
  expect(hist.invocations.map((i) => [i.status, i.result])).toEqual([
    ['error', 'boom'],
    ['ok', '3'],
  ])
})

test('nothing is there yet: empty lists, no settings', async () => {
  rmSync(join(piFolder(), 'chats'), { recursive: true, force: true }) // (the chats are kept in Pi's folder, shared with the test above)
  const empty = createFiles((url, init = {}) =>
    filesRoute(
      new Request(`http://local.test${url}`, init),
      decodeURIComponent(String(url).replace(/^.*\/api\/files\//, '')),
      {
        base: mkdtempSync(join(tmpdir(), 'zod-empty-')),
      },
    ),
  )
  expect(await readChats(empty)).toEqual([])
  expect(await readSettings(empty)).toEqual({})
  expect(await readRoutines(empty)).toEqual([])
})
