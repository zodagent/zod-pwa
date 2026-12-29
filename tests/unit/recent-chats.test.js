import { expect, test } from 'bun:test'
import { pickRecent, recentStep } from '../../src/client/three/canvas/recentChats.js'

const c = (id, ts, extra = {}) => ({ id, title: id, ts, ...extra })

test('every chat is recent, newest first, each with its folder; new and answering ones too, not pinned, sub- or hidden ones', () => {
  const convs = [
    c('a', 10),
    c('b', 50),
    c('c', 40, { pin: true }),
    c('d', 30, { parent: 'a' }),
    c('e', undefined, { fresh: true }), // a new chat nothing was sent to: it has no time, it is the newest
    c('f', 20),
    c('g', 70), // one that is answering now
    c('h', 0),
    c('i', 5),
    c('j', 4),
    c('k', 3),
  ]
  const got = pickRecent(convs, {
    hidden: new Set(['f']),
    folderOf: (x) => (x.id === 'b' ? 'Downloads' : ''),
    cap: Number.POSITIVE_INFINITY,
    now: 1000,
  })
  expect(got.map((x) => x.c.id)).toEqual(['e', 'g', 'b', 'a', 'i', 'j', 'k'])
  expect(got[2].folder).toBe('Downloads')
  expect(pickRecent(convs, { cap: 2 })).toHaveLength(2)
  expect(pickRecent([])).toEqual([])
})

test('the header arrows step through the Recent list: back is older, forward is newer, none past the ends', () => {
  const ids = ['new', 'mid', 'old']
  expect(recentStep(ids, 'mid', 'back')).toBe('old')
  expect(recentStep(ids, 'mid', 'fwd')).toBe('new')
  expect(recentStep(ids, 'old', 'back')).toBeNull()
  expect(recentStep(ids, 'new', 'fwd')).toBeNull()
  expect(recentStep(ids, 'pinned', 'back')).toBe('new') // a chat outside the list: back enters it at the newest
  expect(recentStep(ids, 'pinned', 'fwd')).toBeNull()
  expect(recentStep([], 'x', 'back')).toBeNull()
})
