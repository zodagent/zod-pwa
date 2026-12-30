import { describe, expect, test } from 'bun:test'
import { chatState } from '../../src/client/three/canvas/chatDot.js'

describe('the sidebar dot of a chat', () => {
  test('says what the chat is doing or wants, most urgent first', () => {
    const none = new Set()
    const running = new Set(['a'])
    expect(chatState('a', [], none)).toBe('')
    expect(chatState('a', [{ session: 'a', unread: true, level: 'info' }], none)).toBe('done')
    const both = [
      { session: 'a', unread: true, level: 'warn' },
      { session: 'a', unread: true, level: 'bad' },
    ]
    expect(chatState('a', both, none)).toBe('bad')
    expect(chatState('a', both, running)).toBe('work')
    const ask = [{ session: 'a', approval: 'x' }]
    expect(chatState('a', ask, running)).toBe('wait')
    expect(chatState('b', ask, running)).toBe('')
  })
})
