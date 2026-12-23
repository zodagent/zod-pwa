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
