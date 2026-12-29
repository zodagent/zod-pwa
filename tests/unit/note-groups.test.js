import { expect, test } from 'bun:test'
import { chipOf, groupNotes } from '../../src/client/three/canvas/noteGroups.js'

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
