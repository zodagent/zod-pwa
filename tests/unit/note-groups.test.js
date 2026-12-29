import { expect, test } from 'bun:test'
import { chipOf, groupNotes, opens } from '../../src/client/three/canvas/noteGroups.js'

const n = (id, title, extra = {}) => ({
  id,
  title,
  kind: 'toast',
  level: 'info',
  unread: true,
  t: 100 - Number(id.slice(1)),
  sub: '',
  ...extra,
})

test('neighbours that are the same notification become one row with a count; the newest leads', () => {
  const g = groupNotes([
    n('a1', 'Zod is up to date'),
    n('a2', 'Zod is up to date'),
    n('a3', 'Zod is up to date'),
    n('a4', 'you check'),
    n('a5', 'Zod is up to date'),
  ])
  expect(g.map((x) => [x.n.title, x.count])).toEqual([
    ['Zod is up to date', 3],
    ['you check', 1],
    ['Zod is up to date', 1], // a different one in between keeps them apart: the list still reads in time order
  ])
  expect(g[0].n.id).toBe('a1')
  expect(g[0].members.map((x) => x.id)).toEqual(['a1', 'a2', 'a3'])
  expect(chipOf(g[0])).toBe('×3')
  expect(chipOf(g[1])).toBe('')
})

test('a stored count counts too, and a row is unread when any member is', () => {
  const g = groupNotes([n('a1', 'Done', { unread: false, count: 2 }), n('a2', 'Done', { unread: true })])
  expect(g).toHaveLength(1)
  expect(g[0].count).toBe(3)
  expect(g[0].unread).toBe(true)
  expect(groupNotes([n('a1', 'Done', { unread: false }), n('a2', 'Done', { unread: false })])[0].unread).toBe(false)
})

test('a question waiting for an answer, and a problem, are never merged; a different body or kind keeps rows apart', () => {
  expect(groupNotes([n('a1', 'Allow ls?', { approval: 'c1' }), n('a2', 'Allow ls?', { approval: 'c2' })])).toHaveLength(
    2,
  )
  expect(
    groupNotes([n('a1', 'Routine failed', { level: 'bad' }), n('a2', 'Routine failed', { level: 'bad' })]),
  ).toHaveLength(2)
  expect(
    groupNotes([n('a1', 'Routine slow', { level: 'warn' }), n('a2', 'Routine slow', { level: 'warn' })]),
  ).toHaveLength(2)
  expect(groupNotes([n('a1', 'Done', { sub: 'x' }), n('a2', 'Done', { sub: 'y' })])).toHaveLength(2)
  expect(groupNotes([n('a1', 'Done', { kind: 'toast' }), n('a2', 'Done', { kind: 'routine' })])).toHaveLength(2)
  expect(groupNotes([])).toEqual([])
})

const chat = (id, session, title, extra = {}) => n(id, title, { session, ...extra })
const looks = {
  folderOf: (s) => ({ c1: 'Downloads', c2: 'Downloads', c3: '' })[s] || '',
  titleOf: (s) => ({ c1: 'Location questions', c2: 'Other chat', c3: 'Notes' })[s] || '',
}

test('the notifications of one chat are one row, even with other notifications between them; the row leads by its newest member', () => {
  const g = groupNotes(
    [
      chat('a1', 'c1', 'tell me my location'),
      n('a2', 'Zod is up to date'),
      chat('a3', 'c1', 'give me my street adress'),
      chat('a4', 'c2', 'a different chat'),
      chat('a5', 'c1', 'you check'),
    ],
    looks,
  )
  expect(g.map((x) => [x.by, x.count])).toEqual([
    ['chat', 3],
    ['same', 1],
    ['chat', 1],
  ])
  expect(g[0].title).toBe('Location questions') // the chat's own title
  expect(g[0].folder).toBe('Downloads')
  expect(g[0].members.map((x) => x.id)).toEqual(['a1', 'a3', 'a5']) // newest first
  expect(chipOf(g[0])).toBe('×3')
  expect(g[0].key).toBe('chat:c1|Downloads') // steady: it stays open when a new one arrives
  expect(g[2].title).toBe('a different chat') // one member: just that notification
  expect(g[2].folder).toBe('')
})

test('the same chat in two folders is two rows (the chat moved), and a lone notification of a chat stays a plain row', () => {
  const g = groupNotes([chat('a1', 'c1', 'x'), chat('a2', 'c1', 'y')], {
    folderOf: (s) => (s === 'c1' ? 'A' : ''),
    titleOf: () => '',
  })
  expect(g).toHaveLength(1)
  const moved = groupNotes([chat('a1', 'c1', 'x'), chat('a2', 'c1', 'y')], {
    folderOf: (() => {
      let i = 0
      return () => (i++ ? 'B' : 'A')
    })(),
    titleOf: () => '',
  })
  expect(moved).toHaveLength(2)
  expect(groupNotes([chat('a1', 'c3', 'only one')], looks)[0].folder).toBe('')
})

test('a question waiting for an answer and a problem of a chat stay separate rows beside its group', () => {
  const g = groupNotes(
    [
      chat('a1', 'c1', 'reply one'),
      chat('a2', 'c1', 'Allow ls?', { approval: 'c9' }),
      chat('a3', 'c1', 'Routine failed', { level: 'bad' }),
      chat('a4', 'c1', 'reply two'),
    ],
    looks,
  )
  expect(g.map((x) => [x.by, x.n.title])).toEqual([
    ['chat', 'reply one'],
    ['one', 'Allow ls?'],
    ['one', 'Routine failed'],
  ])
  expect(g[0].count).toBe(2)
})

test('a group is unread when any member is, and its count adds the stored counts', () => {
  const g = groupNotes([chat('a1', 'c1', 'x', { unread: false }), chat('a2', 'c1', 'y', { count: 2 })], looks)
  expect(g[0].unread).toBe(true)
  expect(g[0].count).toBe(3)
  expect(opens(g[0])).toBe(true)
  expect(opens(groupNotes([chat('a1', 'c1', 'x')], looks)[0])).toBe(false)
})
