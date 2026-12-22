import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'zod-prompt-'))
const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB, ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test("a run started over the API records what was asked, once, and the app composer's own message is left alone", async () => {
  const { wrapEmitWithPersistence } = await import('../../src/server/chat/chat-persist.js')
  const { listRuns } = await import('../../src/server/chat/chat-files.js')
  const seen = []
  const emit = wrapEmitWithPersistence('api-1', (e) => seen.push(e.kind))
  const msg = { mid: 'u1', role: 'user', text: 'what is overdue', senderId: 'human', senderName: 'You' }
  emit({ kind: 'user_msg', runId: 'api-1', msg })
  emit({ kind: 'user_msg', runId: 'api-1', msg: { ...msg, mid: 'u2' } }) // the same question with nothing said in between is one message
  emit({ kind: 'msg_start', runId: 'api-1', msg: { mid: 'a1', role: 'assistant', text: 'ok' } })
  emit({ kind: 'user_msg', runId: 'api-1', msg: { ...msg, mid: 'u3' } }) // asked again after an answer: a new message
  emit({ kind: 'done', runId: 'api-1' })
  const run = listRuns().find((r) => r.id === 'api-1')
  expect(run.messages.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([
    'what is overdue',
    'what is overdue',
  ])
  expect(seen).toEqual(['user_msg', 'user_msg', 'msg_start', 'user_msg', 'done']) // the window gets it too, and shows it once
})

test('text streamed into one message across a flush is saved whole, not just the part after the flush', async () => {
  const { wrapEmitWithPersistence } = await import('../../src/server/chat/chat-persist.js')
  const { listRuns } = await import('../../src/server/chat/chat-files.js')
  const emit = wrapEmitWithPersistence('flush-1', () => {})
  emit({ kind: 'msg_start', runId: 'flush-1', msg: { mid: 'a1', role: 'assistant', text: '', streaming: true } })
  emit({ kind: 'token', runId: 'flush-1', mid: 'a1', text: 'FIRST PART (a dashboard drawn after a tool call). ' })
  await new Promise((r) => setTimeout(r, 900)) // longer than the token flush: the first part is written on its own
  emit({ kind: 'token', runId: 'flush-1', mid: 'a1', text: 'And what the model said afterwards.' })
  emit({ kind: 'msg_end', runId: 'flush-1', mid: 'a1' })
  emit({ kind: 'done', runId: 'flush-1' })
  const run = listRuns().find((r) => r.id === 'flush-1')
  expect(run.messages.find((m) => m.mid === 'a1').text).toBe(
    'FIRST PART (a dashboard drawn after a tool call). And what the model said afterwards.',
  )
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
