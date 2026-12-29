import { expect, test } from 'bun:test'
import { createNotifications } from '../../src/client/runtime/browser-hub/notifications.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

function make() {
  const events = []
  const raised = []
  const n = createNotifications({
    files: createFileStore(memoryAdapter()),
    emit: (_r, e) => events.push(e),
    getSettings: () => ({}),
    raise: (t, b) => raised.push([t, b]),
  })
  return { n, events, raised }
}

test('add keeps a note, pushes the list to the window and raises a browser notification', async () => {
  const { n, events, raised } = make()
  await n.op({ op: 'add', item: { title: 'Work finished', body: 'all done', tone: 'success' } })
  const items = events.at(-1).patch.notifications.items
  expect(items.map((i) => i.title)).toEqual(['Work finished'])
  expect(raised).toEqual([['Zod', 'Work finished — all done']])
})

test('ephemeral notes are not raised; the same line twice in 2 s is one; read, dismiss and clear work', async () => {
  const { n, raised } = make()
  await n.op({ op: 'add', item: { title: 'Now doing this…', ephemeral: true } })
  expect(raised).toEqual([])
  await n.op({ op: 'add', item: { title: 'A' } })
  expect((await n.op({ op: 'add', item: { title: 'A' } })).same).toBe(true)
  const [a] = (await n.read()).filter((i) => i.title === 'A')
  await n.op({ op: 'read', id: a.id })
  expect((await n.read()).find((i) => i.id === a.id).read).toBe(true)
  await n.op({ op: 'dismiss', id: a.id })
  expect((await n.read()).some((i) => i.id === a.id)).toBe(false)
  await n.op({ op: 'clear' })
  expect(await n.read()).toEqual([])
  expect((await n.op({ op: 'nope' })).ok).toBe(false)
})

test('the same notification again is one with a count, not another line (and not raised again)', async () => {
  const { n, events, raised } = make()
  const T = 1_700_000_000_000
  await n.op({ op: 'add', item: { title: 'Work finished', body: 'x', at: T } })
  const r = await n.op({ op: 'add', item: { title: 'Work finished', body: 'x', at: T + 30_000 } })
  expect(r.bumped).toBe(true)
  await n.op({ op: 'add', item: { title: 'Work finished', body: 'x', at: T + 60_000 } })
  const items = events.at(-1).patch.notifications.items
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ count: 3, at: T + 60_000, read: false })
  expect(raised).toHaveLength(1) // the browser was told once
  // after ten minutes it is a new one; a different body is a different one
  await n.op({ op: 'add', item: { title: 'Work finished', body: 'x', at: T + 20 * 60_000 } })
  await n.op({ op: 'add', item: { title: 'Work finished', body: 'y', at: T + 20 * 60_000 + 5000 } })
  expect((await n.read()).length).toBe(3)
})

test('a read one, a problem, a question and a "now doing this" are never folded into another', async () => {
  const { n } = make()
  const T = 1_700_000_000_000
  await n.op({ op: 'add', item: { id: 'a', title: 'Done', at: T } })
  await n.op({ op: 'read', id: 'a' })
  await n.op({ op: 'add', item: { title: 'Done', at: T + 5000 } }) // the first was read: this one is news
  await n.op({ op: 'add', item: { title: 'Routine failed', tone: 'error', at: T + 10_000 } })
  await n.op({ op: 'add', item: { title: 'Routine failed', tone: 'error', at: T + 15_000 } })
  await n.op({ op: 'add', item: { title: 'Allow ls?', kind: 'approval', at: T + 20_000 } })
  await n.op({ op: 'add', item: { title: 'Allow ls?', kind: 'approval', at: T + 25_000 } })
  expect((await n.read()).map((i) => i.title).sort()).toEqual([
    'Allow ls?',
    'Allow ls?',
    'Done',
    'Done',
    'Routine failed',
    'Routine failed',
  ])
})

test('"Zod is up to date" is said once a day, read or not', async () => {
  const { n } = make()
  const T = 1_700_000_000_000
  await n.op({ op: 'add', item: { id: 'u', title: 'Zod is up to date', at: T } })
  await n.op({ op: 'read', id: 'u' })
  await n.op({ op: 'add', item: { title: 'Zod is up to date', at: T + 3 * 3600_000 } })
  let all = await n.read()
  expect(all).toHaveLength(1)
  expect(all[0].count).toBe(2)
  expect(all[0].read).toBe(true) // a repeat does not make it news again
  await n.op({ op: 'add', item: { title: 'Zod is up to date', at: T + 29 * 3600_000 } })
  all = await n.read()
  expect(all).toHaveLength(2)
})
