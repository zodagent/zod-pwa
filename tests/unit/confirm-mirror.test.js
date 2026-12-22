// A sub-agent's Allow / Deny question reaches the chat that started it as well as its own chat.
import { expect, test } from 'bun:test'
import { updateRun } from '../../src/server/chat/chat-files.js'
import { announceConfirm } from '../../src/server/hub/confirm-mirror.js'

test('a sub-agent question is also asked in its parent chat, labelled with the sub-agent', () => {
  updateRun(
    'sub-mirror-1',
    (r) => {
      r.subagentOf = 'parent-mirror-1'
      r.title = 'sleeper one'
    },
    { create: true },
  )
  const sent = []
  announceConfirm((m) => sent.push(m.event), 'sub-mirror-1', { kind: 'confirm', id: 'abc', text: 'run rm x' })
  expect(sent.map((e) => e.runId)).toEqual(['sub-mirror-1', 'parent-mirror-1'])
  expect(sent[0].text).toBe('run rm x')
  expect(sent[1].text).toBe('[sleeper one] run rm x')
  expect(sent[1].id).toBe('abc') // one id: answering either settles the one question

  const resolved = []
  announceConfirm((m) => resolved.push(m.event), 'sub-mirror-1', { kind: 'confirm_resolved', id: 'abc', ok: true })
  expect(resolved.map((e) => e.runId)).toEqual(['sub-mirror-1', 'parent-mirror-1'])
})

test('an ordinary chat is announced once', () => {
  const sent = []
  announceConfirm((m) => sent.push(m.event), 'plain-chat', { kind: 'confirm', id: 'z', text: 't' })
  expect(sent.length).toBe(1)
})

test('a sub-agent of a sub-agent asks in every chat above it, up to the one the person is in', () => {
  updateRun(
    'sub-deep-b',
    (r) => {
      r.subagentOf = 'sub-deep-a'
      r.title = 'inner'
    },
    { create: true },
  )
  updateRun(
    'sub-deep-a',
    (r) => {
      r.subagentOf = 'main-deep'
      r.title = 'outer'
    },
    { create: true },
  )
  const sent = []
  announceConfirm((m) => sent.push(m.event), 'sub-deep-b', { kind: 'confirm', id: 'q', text: 'do it' })
  expect(sent.map((e) => e.runId)).toEqual(['sub-deep-b', 'sub-deep-a', 'main-deep'])
  expect(sent[2].text).toBe('[inner] do it') // labelled with the one that asked
  expect(sent.every((e) => e.id === 'q')).toBe(true) // one question, settled once
})
