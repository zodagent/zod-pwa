import { expect, test } from 'bun:test'
import { pickRecent } from '../../src/client/three/canvas/recentChats.js'

const c = (id, ts, extra = {}) => ({ id, title: id, ts, ...extra })

test('the latest chats, newest first, each with its folder; not pinned, running, empty or hidden ones', () => {
  const convs = [
    c('a', 10),
    c('b', 50),
    c('c', 40, { pin: true }),
    c('d', 30, { parent: 'a' }),
    c('e', 60, { fresh: true }),
    c('f', 20),
    c('g', 70),
    c('h', 0),
    c('i', 5),
    c('j', 4),
    c('k', 3),
  ]
  const got = pickRecent(convs, {
    hidden: new Set(['f']),
    running: (id) => id === 'g',
    folderOf: (x) => (x.id === 'b' ? 'Downloads' : ''),
  })
  expect(got.map((x) => x.c.id)).toEqual(['b', 'a', 'i', 'j', 'k'])
  expect(got[0].folder).toBe('Downloads')
  expect(pickRecent(convs, { cap: 2 })).toHaveLength(2)
  expect(pickRecent([])).toEqual([])
})
