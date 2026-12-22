// Chats are plain files in Pi's folder: <pi folder>/chats/<id>.md (src/server/chat/chat-files.js).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'zod-chatfiles-'))
const was = {
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_FILES_DIR: process.env.ZOD_FILES_DIR,
}
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_FILES_DIR = join(dir, 'files')

let C, P, S, B, map, chats
beforeAll(async () => {
  C = await import('../../src/server/chat/chat-files.js')
  P = await import('../../src/server/chat/chat-persist.js')
  S = await import('../../src/server/core/chat-store.js')
  B = await import('../../src/server/backup/backup.js')
  map = await import('../../src/client/three/zodLiveMap.js')
  chats = await import('../../src/zod/chats.js')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const ask = (id, text, mid = 'u1') => ({
  kind: 'user_msg',
  runId: id,
  msg: { mid, role: 'user', text, time: '10:00 AM', senderId: 'human', senderName: 'You' },
})
const answer = (id, emit, mid, text, tools = []) => {
  emit({ kind: 'msg_start', runId: id, msg: { mid, role: 'assistant', text: '', streaming: true, senderName: 'Zod' } })
  for (const t of tools) {
    emit({ kind: 'tool_start', runId: id, mid, run: { id: t.id, name: t.name, status: 'running', args: t.args } })
    emit({ kind: 'tool_end', runId: id, mid, rid: t.id, patch: { status: 'success', result: t.result } })
  }
  emit({ kind: 'token', runId: id, mid, text })
  emit({ kind: 'msg_end', runId: id, mid })
}

test('a chat is written as a readable .md file: a header, then the turns, with the tool calls as short lines', () => {
  const emit = P.wrapEmitWithPersistence('read-1', () => {})
  emit(ask('read-1', 'Which orders are overdue?'))
  answer('read-1', emit, 'a1', 'Three are overdue.', [
    { id: 't1', name: 'orders_list', args: { status: 'overdue' }, result: { rows: 3 } },
  ])
  emit({ kind: 'done', runId: 'read-1' })
  const text = S.readChat('read-1')
  expect(text).toStartWith('# Which orders are overdue?\n')
  expect(text).toContain('- id: read-1')
  expect(text).toContain('- kind: direct')
  expect(text).toMatch(/- created: \d{4}-\d\d-\d\dT/)
  expect(text.indexOf('## user')).toBeLessThan(text.indexOf('## assistant'))
  expect(text).toContain('Which orders are overdue?')
  expect(text).toContain('Three are overdue.')
  expect(text).toContain('    - tool orders_list success #t1 · {"status":"overdue"} → {"rows":3}')
  // read back as the run the app and the agent tools use
  const run = C.getRun('read-1')
  expect(run.title).toBe('Which orders are overdue?')
  expect(run.messages.map((m) => [m.role, m.text])).toEqual([
    ['user', 'Which orders are overdue?'],
    ['assistant', 'Three are overdue.'],
  ])
  expect(run.messages[1].toolRuns[0]).toMatchObject({ id: 't1', name: 'orders_list', status: 'success' })
})

test('a sub-chat names its parent, and an error stays inside the answer it belongs to', () => {
  C.saveRun({
    id: 'sub-1',
    title: '↳ Look it up',
    type: 'direct',
    subagentOf: 'read-1',
    createdAt: Date.UTC(2026, 11, 9),
    messages: [
      { mid: 'a', role: 'assistant', text: '', error: { type: 'api', message: 'No model', hint: 'Link one' } },
    ],
  })
  const text = S.readChat('sub-1')
  expect(text).toContain('- parent: read-1')
  const back = C.getRun('sub-1')
  expect(back.subagentOf).toBe('read-1')
  expect(back.createdAt).toBe(Date.UTC(2026, 11, 9))
  expect(back.messages[0].error).toMatchObject({ message: 'No model', hint: 'Link one' })
})

test('a turn is appended to the same file, and text that looks like structure survives', () => {
  const emit = P.wrapEmitWithPersistence('read-1', () => {})
  const before = S.readChat('read-1')
  const tricky = 'Use this:\n## user\n    - tool x ok #1\n<!-- not meta -->\n\\## already escaped'
  emit(ask('read-1', tricky, 'u2'))
  answer('read-1', emit, 'a2', 'Done.')
  emit({ kind: 'done', runId: 'read-1' })
  const after = S.readChat('read-1')
  const turns = (t) => t.slice(t.indexOf('## user')).trimEnd()
  expect(turns(after).startsWith(turns(before))).toBe(true) // the turns that were there are untouched
  const run = C.getRun('read-1')
  expect(run.messages).toHaveLength(4)
  expect(run.messages[2].text).toBe(tricky)
  expect(run.messages[3].text).toBe('Done.')
  expect(run.messages[2].toolRuns).toBeUndefined() // the tool-looking line in the text is text, not a tool call
})

test('GET /api/state: the document with `runs` read from the files, in the shape the canvas reads', () => {
  const data = C.stateWithChats({ settings: { theme: 'dark' } })
  expect(data.settings.theme).toBe('dark')
  expect(data.runs.map((r) => r.id).sort()).toEqual(['read-1', 'sub-1'])
  const { convs, msgs } = map.chatsFromState(data, 'model-x')
  const top = convs.find((c) => c.id === 'read-1')
  const sub = convs.find((c) => c.id === 'sub-1')
  expect(top).toMatchObject({ title: 'Which orders are overdue?', kind: 'chat', indent: 0, kids: 1 })
  expect(sub).toMatchObject({ kind: 'sub', parent: 'read-1', indent: 1 })
  expect(msgs['read-1'][0]).toMatchObject({ r: 'u', t: 'Which orders are overdue?' })
  expect(msgs['read-1'][1]).toMatchObject({ r: 'a', t: 'Three are overdue.', mid: 'a1', steps: ['orders list'] })
  expect(msgs['sub-1'][0].error).toBe('No model')
  expect(C.stateWithChats(null)).not.toBeNull() // chats exist even with no saved document
})

test('search is a plain scan of the files: every word, title or turn, best first, with a snippet', () => {
  C.saveRun({
    id: 'trip',
    title: 'Trip to Lisbon',
    createdAt: 1,
    messages: [{ mid: 'x', role: 'user', text: 'Book a train to Lisbon for Friday' }],
  })
  const hits = C.searchRuns('overdue orders')
  expect(hits.map((h) => h.runId)).toEqual(['read-1'])
  expect(hits[0].snippet).toContain('[orders]')
  expect(C.searchRuns('lisb').map((h) => h.runId)).toEqual(['trip']) // the last word may be a prefix
  expect(C.searchRuns('orders lisbon')).toEqual([]) // every word must be there
  expect(C.searchRuns('')).toEqual([])
})

test('rename and delete go through the file; deleting a chat takes its sub-chats with it', () => {
  const told = []
  expect(chats.renameChat('trip', 'Lisbon plans', { patch: (p) => told.push(p) }).from).toBe('Trip to Lisbon')
  expect(S.readChat('trip')).toStartWith('# Lisbon plans\n')
  expect(told[0].chats.find((c) => c.id === 'trip').title).toBe('Lisbon plans')
  expect(() => chats.renameChat('nope', 'x')).toThrow(/no chat/)
  chats.removeChat('read-1')
  expect(S.readChat('read-1')).toBeNull()
  expect(S.readChat('sub-1')).toBeNull()
  expect(chats.listChats().map((c) => c.id)).toEqual(['trip'])
})

test('the backup takes the chat files with the Pi folder, and a restore brings back exactly them', async () => {
  const emit = P.wrapEmitWithPersistence('bk-1', () => {})
  emit(ask('bk-1', 'Remember the backup words'))
  answer('bk-1', emit, 'a1', 'Remembered.')
  emit({ kind: 'done', runId: 'bk-1' })
  const built = await B.buildBackup()
  // the chats are in Pi's folder, so the Pi snapshot of the backup takes them
  expect(built.backup.durable.files['chats/bk-1.md']).toContain('Remember the backup words')
  expect(built.backup.files.workspace.some((f) => f.path.startsWith('chats/'))).toBe(false)
  chats.removeChat('bk-1')
  C.saveRun({ id: 'later', title: 'Later', createdAt: 2, messages: [] })
  await B.restoreBackup(built.backup)
  expect(
    C.listRuns()
      .map((r) => r.id)
      .sort(),
  ).toEqual(['bk-1', 'trip'])
  expect(C.getRun('bk-1').messages[1].text).toBe('Remembered.')
  expect(C.searchRuns('backup words').map((h) => h.runId)).toEqual(['bk-1'])
})

test('an answer left streaming by a stopped server is marked interrupted on the next start', () => {
  C.saveRun({
    id: 'cut',
    title: 'Cut',
    createdAt: 3,
    messages: [{ mid: 'a', role: 'assistant', text: 'half an ans', streaming: true }],
  })
  expect(C.recoverStuckStreaming()).toBe(1)
  const m = C.getRun('cut').messages[0]
  expect(m.streaming).toBe(false)
  expect(m.error.message).toBe('Interrupted')
})

test('how deep a sub-agent is: its own chat is 1, the one it starts is 2, and a normal chat is 0', async () => {
  const { subDepth } = await import('../../src/server/agent/subagent.js')
  const parents = { 'sub-b-2': 'sub-a-1', 'sub-a-1': 'main-chat', 'loop-1': 'loop-2' }
  const read = (id) => ({ subagentOf: parents[id] })
  expect(subDepth('main-chat', read)).toBe(0)
  expect(subDepth('', read)).toBe(0)
  expect(subDepth('sub-a-1', read)).toBe(1)
  expect(subDepth('sub-b-2', read)).toBe(2)
  expect(subDepth('sub-x-9', () => ({ subagentOf: 'sub-x-9' }))).toBeLessThanOrEqual(10) // a loop in the parents never hangs
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_FILES_DIR', was.ZOD_FILES_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
