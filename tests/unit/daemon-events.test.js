import { describe, expect, test } from 'bun:test'
import { createSseParser, readConn, watchDaemon } from '../../src/client/runtime/daemon-events.js'

describe('the daemon stream', () => {
  test('events are read as they complete, across chunk edges, with comments and ids', () => {
    const feed = createSseParser()
    expect(feed(': open\n\nevent: status\ndata: {"pa')).toEqual([])
    const got = feed('used":true}\n\nevent: activity\nid: 7\ndata: {"tool":"fs_read"}\n\n: ping\n\n')
    expect(got).toEqual([
      { event: 'status', data: '{"paused":true}', id: '' },
      { event: 'activity', data: '{"tool":"fs_read"}', id: '7' },
    ])
    expect(feed('event: status\r\ndata: 1\r\n\r\n')).toEqual([{ event: 'status', data: '1', id: '' }])
  })

  test("this browser's access comes from the shared storage, and only when it is whole", () => {
    const win = (v) => ({ localStorage: { getItem: () => v } })
    expect(readConn(win(JSON.stringify({ daemon: '{"port":8785,"token":"t"}' })))).toEqual({ port: 8785, token: 't' })
    expect(readConn(win(JSON.stringify({ daemon: { port: 8781, token: 'x' } })))).toEqual({ port: 8781, token: 'x' })
    expect(readConn(win('{}'))).toBeNull()
    expect(readConn(win('nonsense'))).toBeNull()
    expect(readConn(win(JSON.stringify({ daemon: '{"port":8785}' })))).toBeNull()
  })

  test('it follows the stream, tells each event, and asks again from the last id', async () => {
    const calls = []
    const body = (text) =>
      new ReadableStream({
        start: (c) => {
          c.enqueue(new TextEncoder().encode(text))
          c.close()
        },
      })
    const win = { localStorage: { getItem: () => JSON.stringify({ daemon: '{"port":8780,"token":"tok"}' }) } }
    const seen = []
    let stop = () => {}
    const done = new Promise((resolve) => {
      stop = watchDaemon(win, {
        fetchImpl: async (url, init) => {
          calls.push({ url, auth: init.headers.authorization, last: init.headers['last-event-id'] })
          return calls.length === 1
            ? { ok: true, body: body('event: status\ndata: {"a":1}\n\nevent: activity\nid: 5\ndata: {"tool":"x"}\n\n') }
            : { ok: true, body: body('event: status\ndata: {"a":2}\n\n') }
        },
        onEvent: (name, data) => {
          seen.push([name, data])
          if (seen.length === 3) resolve()
        },
      })
    })
    await done
    stop()
    expect(seen).toEqual([
      ['status', { a: 1 }],
      ['activity', { tool: 'x' }],
      ['status', { a: 2 }],
    ])
    expect(calls[0]).toEqual({ url: 'http://127.0.0.1:8780/api/daemon/events', auth: 'Bearer tok', last: undefined })
    expect(calls[1].last).toBe('5')
  })
})
