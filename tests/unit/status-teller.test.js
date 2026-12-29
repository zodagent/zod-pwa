import { expect, test } from 'bun:test'
import { FRAMES, frameOf, PHASE_INK } from '../../src/client/three/canvas/statusFrames.js'
import {
  doingOf,
  fmtElapsed,
  gerund,
  overall,
  recentSteps,
  sentence,
  statusOf,
} from '../../src/client/three/canvas/statusWords.js'

const dec = (decision, extra = {}) => ({ name: 'decision', status: 'success', args: { decision, ...extra } })
const call = (name, args = {}, status = 'success') => ({ name, status, args, durationMs: 120 })
const base = { now: 100000, since: 90000, running: true }

test('elapsed reads like the person would say it', () => {
  expect(fmtElapsed(0)).toBe('0s')
  expect(fmtElapsed(24000)).toBe('24s')
  expect(fmtElapsed(11 * 60000 + 24000)).toBe('11m 24s')
  expect(fmtElapsed(11 * 60000 + 6000)).toBe('11m 06s')
  expect(fmtElapsed(3600000 + 120000)).toBe('1h 2m')
})

test("a tool's words go into the present tense", () => {
  expect(gerund('Cleared the notifications')).toBe('Clearing the notifications')
  expect(gerund('Went to github.com')).toBe('Going to github.com')
  expect(gerund('Looked at the screen')).toBe('Looking at the screen')
  expect(gerund('Moved the chat to ~/Downloads')).toBe('Moving the chat to ~/Downloads')
  expect(gerund('Read the page')).toBe('Reading the page')
  expect(gerund('Ran ls -la')).toBe('Running ls -la')
  expect(gerund('Used Some tool')).toBe('Using Some tool')
  expect(doingOf(call('notifications_manage', { op: 'clear' }))).toBe('Clearing the notifications')
  expect(doingOf(call('browser_navigate', { url: 'https://github.com/x' }))).toBe('Going to github.com')
})

test('the line is worked out from what is really there, most pressing first', () => {
  expect(statusOf({ ...base, running: false })).toBe(null)
  expect(statusOf({ ...base })).toMatchObject({ phase: 'think', text: 'Thinking', since: 90000 })
  // a question waiting for the person beats everything
  const ask = statusOf({
    ...base,
    waiting: { text: 'Allow notifications manage: clear all?' },
    tools: [call('x', {}, 'running')],
  })
  expect(ask).toMatchObject({ phase: 'wait', text: 'Waiting for your OK: notifications manage: clear all' })
  // a running call: its words, present tense
  expect(
    statusOf({ ...base, tools: [dec('Chose browser_snapshot: m: x 90%'), call('browser_snapshot', {}, 'running')] }),
  ).toMatchObject({ phase: 'tool', text: 'Reading the page' })
  // words coming in
  expect(statusOf({ ...base, typing: true, tools: [call('fs_list', {})] })).toMatchObject({
    phase: 'write',
    text: 'Writing the reply',
  })
  // the last row is a decision: what it announced
  expect(
    statusOf({ ...base, tools: [dec('Zod System 3: continue | margin 3.6 | watching | 0.0 ms', { local: 1 })] }),
  ).toMatchObject({ phase: 'decide', text: 'Deciding what comes next' })
  expect(statusOf({ ...base, tools: [dec('Chose tools_search: typesafe/jev-1.16: x 90%')] })).toMatchObject({
    phase: 'decide',
    text: 'Choosing tools_search',
  })
  expect(
    statusOf({
      ...base,
      tools: [dec('Consulting the chat model for the arguments of chat_manage', { verb: 'Consulted' })],
    }),
  ).toMatchObject({ phase: 'write', text: 'Writing the arguments of chat_manage' })
  // a finished call: deciding the next; a failed one: another way
  expect(statusOf({ ...base, tools: [call('fs_list', {})] })).toMatchObject({
    phase: 'decide',
    text: 'Deciding the next step',
  })
  expect(statusOf({ ...base, tools: [call('fs_list', {}, 'error')] })).toMatchObject({ phase: 'fail' })
})

test('the sidebar line: the chat that needs the person first, then how many others work', () => {
  const s = (phase, text) => ({ phase, text, since: 5 })
  expect(overall({ chats: [] })).toBe(null)
  expect(
    overall({
      chats: [
        { id: 'a', status: s('tool', 'Reading the page') },
        { id: 'b', status: s('think', 'Thinking') },
      ],
    }),
  ).toMatchObject({ id: 'a', phase: 'tool', text: 'Zod is reading the page · 1 other chat' })
  expect(
    overall({
      chats: [
        { id: 'a', status: s('tool', 'Reading the page') },
        { id: 'b', status: s('wait', 'Waiting for your OK: x') },
        { id: 'c', status: s('think', 'Thinking') },
      ],
    }),
  ).toMatchObject({ id: 'b', text: 'Zod is waiting for your OK · 2 other chats' })
  expect(overall({ chats: [], routines: ['Morning mail'] }).text).toBe('Zod is running the routine “Morning mail”')
  expect(overall({ chats: [], routines: ['a', 'b'] }).text).toBe('Zod is running 2 routines')
  expect(overall({ chats: [], update: 'Downloading the update… 40%' }).text).toBe('Downloading the update… 40%')
  expect(sentence(s('write', 'Writing the reply'))).toBe('Zod is writing the reply')
})

test('the details list the last finished steps', () => {
  const steps = recentSteps(
    [
      dec('x'),
      call('fs_list', { path: '~/Downloads' }),
      call('browser_wait', {}, 'running'),
      call('notifications_manage', { op: 'clear' }, 'error'),
    ],
    5,
  )
  expect(steps).toEqual([
    { text: 'Listed ~/Downloads', ok: true, ms: 120 },
    { text: 'Cleared the notifications', ok: false, ms: 120 },
  ]) // the decision and the call still running are not finished steps
})

test('every phase has its own quiet braille animation that moves', () => {
  for (const phase of ['think', 'decide', 'tool', 'write', 'wait', 'fail']) {
    expect(FRAMES[phase].f.length).toBeGreaterThan(3)
    expect(PHASE_INK[phase]).toMatch(/^#[0-9a-f]{6}$/)
    const a = frameOf(phase, 0).glyph,
      b = frameOf(phase, FRAMES[phase].ms).glyph
    expect(a).not.toBe(b)
    for (const g of FRAMES[phase].f) expect([...g].every((ch) => ch >= '⠀' && ch <= '⣿')).toBe(true) // braille cells only
  }
  expect(frameOf('nope', 0).glyph).toBe(FRAMES.tool.f[0])
})
