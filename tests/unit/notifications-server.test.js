import { expect, test } from 'bun:test'
import { addNotification, notificationsOp, readNotifications } from '../../src/server/core/notifications.js'

// The server is the one writer of the notifications: the window's toasts, a flow's notify: and the verbs all go through notificationsOp.
const items = () => readNotifications()

test('add, the same line twice in a moment is one, read, read all, dismiss, clear', () => {
  notificationsOp({ op: 'clear' })
  const a = notificationsOp({ op: 'add', item: { id: 'n-a', title: 'Backup failed', tone: 'error', kind: 'error' } })
  expect(a.item.id).toBe('n-a')
  expect(notificationsOp({ op: 'add', item: { title: 'Backup failed', kind: 'error' } }).same).toBe(true)
  addNotification({ title: 'From a flow' })
  expect(items().map((x) => x.title)).toEqual(['From a flow', 'Backup failed'])
  notificationsOp({ op: 'read', id: 'n-a' })
  expect(items().find((x) => x.id === 'n-a').read).toBe(true)
  notificationsOp({ op: 'readAll' })
  expect(items().every((x) => x.read)).toBe(true)
  notificationsOp({ op: 'dismiss', id: 'n-a' })
  expect(items().map((x) => x.title)).toEqual(['From a flow'])
  expect(notificationsOp({ op: 'add', item: {} }).error).toMatch(/title/)
  expect(notificationsOp({ op: 'nope' }).error).toMatch(/op is/)
  notificationsOp({ op: 'clear' })
  expect(items()).toEqual([])
})
