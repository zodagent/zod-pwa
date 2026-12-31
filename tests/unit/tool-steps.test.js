import { expect, test } from 'bun:test'
import { foldSteps, mergeDecisions } from '../../src/client/three/canvas/toolSteps.js'
import {
  callCount,
  headlineParts,
  ownWords,
  toolHeadline,
  toolSummary,
  toolVerb,
} from '../../src/client/three/canvas/toolWords.js'

const dec = (decision, extra = {}) => ({ name: 'decision', args: { decision, ...extra } })
const call = (name, args = {}) => ({ name, args })
// one cycle of the harness, as the panel in the person's screenshot shows it
const cycle = (name, args) => [
  dec('System 3: continue | margin 3.6 | watching | 0.0 ms', { local: 1 }),
  dec(`Chose ${name}: typesafe/jev-1.16: x 90%`),
  dec(`Consulting the chat model for the arguments of ${name}`, { verb: 'Consulted' }),
  call(name, args),
]

test('one call is one line with its decisions folded under it; the same call again and again is one line with a count', () => {
  const list = [
    ...cycle('tools_search', { query: 'list chats' }),
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'new', task: 'list it' }),
  ]
  const fold = foldSteps(list, toolVerb)
  expect(fold).toEqual([
    { type: 'row', index: 3, decisions: [0, 1, 2] },
    { type: 'row', index: 7, decisions: [4, 5, 6] },
    { type: 'row', index: 11, decisions: [8, 9, 10] },
  ]) // different words are different lines: a list and a new chat are not merged
})

test('the same words one after another merge into one line that opens to its calls', () => {
  const list = [
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
  ]
  const fold = foldSteps(list, toolVerb)
  expect(fold).toHaveLength(1)
  expect(fold[0]).toMatchObject({ type: 'group', count: 3, verb: 'Listed the chats' })
  expect(fold[0].steps).toEqual([
    { tool: 3, decisions: [0, 1, 2] },
    { tool: 7, decisions: [4, 5, 6] },
    { tool: 11, decisions: [8, 9, 10] },
  ])
  const searches = foldSteps(
    [call('web_search', { query: 'a' }), call('web_search', { query: 'b' }), call('web_search', { query: 'a' })],
    toolVerb,
  )
  expect(searches[0]).toMatchObject({ type: 'group', count: 3, verb: 'Searched', subj: 'a, b' })
})

test('a lone call is a row; decisions with no call after them are one line of their own', () => {
  const fold = foldSteps(
    [
      call('fs_list', { path: '~/Downloads' }),
      dec('Chose answer: m: x'),
      dec('Writing the reply: x', { verb: 'Timed' }),
    ],
    toolVerb,
  )
  expect(fold[0]).toEqual({ type: 'row', index: 0, decisions: [] })
  expect(fold[1]).toMatchObject({ type: 'decided', verb: 'Wrote the reply', decisions: [1, 2] })
  expect(foldSteps([dec('Chose answer: m: x')], toolVerb)[0]).toMatchObject({
    type: 'decided',
    verb: 'Decided how to answer',
  })
  expect(foldSteps([], toolVerb)).toEqual([])
})

test('a call is described in words, not by its tool name', () => {
  const words = (name, args) => {
    const v = toolVerb(call(name, args))
    return `${v.verb} ${v.subj}`.trim()
  }
  expect(words('notifications_manage', { op: 'clear' })).toBe('Cleared the notifications')
  expect(words('chat_manage', { op: 'new', task: 'list the files', folder: '~/Downloads' })).toBe(
    'Started a chat “list the files” in ~/Downloads',
  )
  expect(words('zod_settings', { op: 'set', key: 'appearance', value: 'dark' })).toBe('Changed appearance to dark')
  expect(words('tools_search', { query: 'rename a chat' })).toBe('Looked for a tool rename a chat')
  expect(words('browser_navigate', { url: 'https://github.com/zodagent/zod-pwa' })).toBe('Went to github.com')
  expect(words('browser_snapshot', {})).toBe('Read the page')
  expect(words('computer_screenshot', {})).toBe('Looked at the screen')
  expect(words('fs_list', { path: '/home/rana/Downloads' })).toBe('Listed /home/rana/Downloads')
  expect(words('connectors_manage', { op: 'connect', id: 'github' })).toBe('Connected github')
  expect(words('shell_run', { command: 'ls -la' })).toBe('Ran ls -la')
  expect(words('some_connector__tool', {})).toBe('Used Some connector: tool')
  expect(ownWords('chat_manage', { op: 'mystery' })).toBe(null)
})

test('the summary line counts the calls first and the decisions behind them', () => {
  const list = [...cycle('chat_manage', { op: 'list' }), ...cycle('chat_manage', { op: 'list' })]
  expect(toolSummary(list)).toBe('Used 2 tools, made 6 decisions')
  expect(callCount(list)).toBe(2)
})

test('inside an opened group the System rows that say the same thing are one row with a count; the calls stay separate', () => {
  const list = [
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
  ]
  const members = list.map((_, i) => i)
  const rows = mergeDecisions(members, (i) => toolVerb(list[i]))
  // per cycle: System 3 continue, System 1 chose, System 1 consulting, then the call: three cycles -> 3 merged decision rows (x3) and 3 calls
  expect(rows.filter((x) => x.count === 3)).toHaveLength(3)
  expect(rows.filter((x) => x.count === 1)).toHaveLength(3)
  expect(rows[0]).toMatchObject({ i: 0, count: 3, also: [4, 8] })
  expect(rows.map((x) => x.i)).toEqual([0, 1, 2, 3, 7, 11])
  // consecutive System rows with no call between them merge as well
  const run = [
    dec('System 3: continue | m', { local: 1 }),
    dec('System 3: continue | m', { local: 1 }),
    dec('System 3: continue | m', { local: 1 }),
  ]
  expect(mergeDecisions([0, 1, 2], (i) => toolVerb(run[i]))).toEqual([{ i: 0, count: 3, also: [1, 2] }])
})

test('the folded line says what was done in plain words, with failures and the time, and no jargon about decisions', () => {
  const fmt = (n) => `${(n / 1000).toFixed(1)} s`
  const one = [...cycle('notifications_manage', { op: 'clear' })]
  expect(toolHeadline(one, { ms: 400, fmt })).toBe('Cleared the notifications  ·  0.4 s')
  const many = [
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
  ]
  expect(toolHeadline(many, { fmt })).toBe('Listed the chats ×3')
  const mixed = [
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('fs_list', { path: '~' }),
    ...cycle('tools_search', { query: 'x' }),
  ]
  expect(toolHeadline(mixed, { bad: 1, ms: 2400, fmt })).toBe('Used 3 tools  ·  1 failed  ·  2.4 s')
  expect(toolHeadline([dec('Chose answer: m: x')], { fmt })).toBe('Decided how to answer')
  expect(toolHeadline(mixed, { fmt })).not.toContain('decision')
  expect(toolVerb(call('browser_batch', { steps: [{ op: 'list_tabs' }, { op: 'wait' }] }))).toMatchObject({
    verb: 'Ran 2 browser steps',
    subj: 'Listed the tabs › Waited',
  })
})

test('a long run of the same call says the first two and how many more', () => {
  const rows = ['a', 'b', 'c', 'd'].map((p) => ({ name: 'fs_read', args: { tool: 'fs_read', path: `src/${p}.js` } }))
  const [g] = foldSteps(rows, toolVerb)
  expect(g).toMatchObject({ type: 'group', count: 4, subj: 'a.js, b.js and 2 more' })
})

test('the headline comes in parts, so a long command can be cut and "failed" is still seen', () => {
  const run = { name: 'shell_run', args: { command: 'ls -lt /a/very/long/path' }, status: 'error' }
  expect(headlineParts([run], { bad: 1, ms: 400 })).toEqual({
    main: 'Ran ls -lt /a/very/long/path',
    bad: 'failed',
    time: '400 ms',
  })
})
