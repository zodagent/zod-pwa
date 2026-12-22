import { describe, expect, test } from 'bun:test'
import { queueClear, queueDrop, queueOf, queuePush, queueShift } from '../../src/client/three/canvas/queue.js'

// only what the queue needs: the chat open now, and the per-chat waiting lists
const fresh = (sel = 'chat-a') => ({ sel, queues: {} })

describe('the waiting-message queue is per chat', () => {
  test('a message queued in one chat is not visible in another', () => {
    const s = fresh()
    queuePush(s, { t: 'first for A' })
    expect(queueOf(s, 'chat-a').length).toBe(1)
    expect(queueOf(s, 'chat-b').length).toBe(0)
  })
  test("shifting takes only that chat's next message", () => {
    const s = fresh()
    queuePush(s, { t: 'a1' })
    queuePush(s, { t: 'a2' })
    queuePush(s, { t: 'b1' }, 'chat-b')
    expect(queueShift(s, 'chat-a').t).toBe('a1')
    expect(queueOf(s, 'chat-a').length).toBe(1)
    expect(queueOf(s, 'chat-b').length).toBe(1)
    expect(queueShift(s, 'chat-b').t).toBe('b1')
    expect(queueShift(s, 'chat-b')).toBe(null)
  })
  test('dropping one message leaves the others, and clearing empties one chat only', () => {
    const s = fresh('chat-x')
    const one = { t: 'x1' }
    queuePush(s, one)
    queuePush(s, { t: 'x2' })
    queueDrop(s, one)
    expect(queueOf(s, 'chat-x').map((q) => q.t)).toEqual(['x2'])
    queuePush(s, { t: 'y1' }, 'chat-y')
    queueClear(s, 'chat-x')
    expect(queueOf(s, 'chat-x').length).toBe(0)
    expect(queueOf(s, 'chat-y').length).toBe(1)
  })
  test('the default chat is the one open', () => {
    const s = fresh('chat-c')
    queuePush(s, { t: 'c1' })
    expect(queueOf(s).length).toBe(1)
    expect(queueShift(s).t).toBe('c1')
    expect(queueOf(s).length).toBe(0)
  })
})
