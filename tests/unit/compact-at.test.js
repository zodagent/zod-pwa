import { expect, test } from 'bun:test'
import { compactPercent, freedLine, setAside } from '../../src/client/three/canvas/compactAt.js'
import { chatsFromState, contextParts, kTokens } from '../../src/client/three/zodLiveMap.js'

test('the older named choices keep their meaning until the slider is moved', () => {
  expect(['Auto', 'Early', 'Late', 'Off', 'junk'].map((o) => compactPercent(null, o))).toEqual([80, 60, 90, 100, 80])
  expect(compactPercent(72, 'Off')).toBe(72)
  expect(compactPercent(3, 'Auto')).toBe(50)
})

test('what a compaction set aside no longer counts, live and after the chat is read again', () => {
  const long = 'x'.repeat(4000)
  const live = [{ t: long }, { t: long }, { t: 'a card', local: true }, { t: 'last' }, { t: 'reply' }]
  setAside(live, 2)
  expect(live.map((m) => !!m.aside)).toEqual([true, true, false, false, false])
  const { msgs } = chatsFromState({
    runs: [
      {
        id: 'c',
        messages: [
          { role: 'user', text: long, aside: true },
          { role: 'assistant', text: long, aside: true, toolRuns: [{ name: 'fs_read', result: long }] },
          { role: 'user', text: 'last' },
          { role: 'assistant', text: 'Memory compacted', compact: { before: 9 }, kept: 'y'.repeat(1000) },
        ],
      },
    ],
  })
  const c = contextParts(msgs.c, [], 100000, 0, { prompt: 100, tools: 0 })
  expect(c.used).toBe(100 + Math.round(1004 * 0.27))
})

test('the result is said in words', () => {
  const j = { by: 'decision model', kept: 9, pieces: 31, freed: 12400, before: 31000, after: 18600 }
  expect(freedLine(j, kTokens)).toBe(
    'Freed 12.4k tokens: 31k is now 18.6k. The decision model kept 9 of 31 earlier pieces',
  )
})
