import { expect, test } from 'bun:test'
import { foldSteps, mergeDecisions } from '../../src/client/three/canvas/toolSteps.js'
import { callCount, ownWords, toolSummary, toolVerb } from '../../src/client/three/canvas/toolWords.js'

const dec = (decision, extra = {}) => ({ name: 'decision', args: { decision, ...extra } })
const call = (name, args = {}) => ({ name, args })
// one cycle of the harness, as the panel in the person's screenshot shows it
const cycle = (name, args) => [
  dec('System 3: continue | margin 3.6 | watching | 0.0 ms', { local: 1 }),
  dec(`Chose ${name}: typesafe/jev-1.16: x 90%`),
  dec(`Consulting the chat model for the arguments of ${name}`, { verb: 'Consulted' }),
  call(name, args),
]

test('a call takes the decisions that led to it, and the same call again and again is one line with a count', () => {
  const list = [
    ...cycle('tools_search', { query: 'list chats' }),
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'new', task: 'list it' }),
  ]
  const fold = foldSteps(list, toolVerb)
  expect(fold).toHaveLength(3)
  expect(fold[0]).toMatchObject({ type: 'group', count: 1, verb: 'Looked for a tool', subj: 'list chats' })
  expect(fold[0].members).toEqual([0, 1, 2, 3])
  // two chat_manage calls with different ops are different lines of words, so they are not merged
  expect(fold[1]).toMatchObject({ type: 'group', count: 1, verb: 'Listed the chats' })
  expect(fold[2]).toMatchObject({ type: 'group', count: 1, verb: 'Started a chat' })
})

test('the same words one after another merge: "Cleared ×3", subjects listed once', () => {
  const list = [
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
    ...cycle('chat_manage', { op: 'list' }),
  ]
  const fold = foldSteps(list, toolVerb)
  expect(fold).toHaveLength(1)
  expect(fold[0]).toMatchObject({ type: 'group', count: 3, verb: 'Listed the chats' })
  expect(fold[0].members).toHaveLength(12)
  const searches = foldSteps(
    [call('web_search', { query: 'a' }), call('web_search', { query: 'b' }), call('web_search', { query: 'a' })],
    toolVerb,
  )
  expect(searches[0]).toMatchObject({ type: 'group', count: 3, verb: 'Searched', subj: 'a, b' })
})

test('a lone call with no decisions stays a plain row; decisions with no call after them are one "Decided" line', () => {
  const fold = foldSteps(
    [
      call('fs_list', { path: '~/Downloads' }),
      dec('Chose answer: m: x'),
      dec('Writing the reply: x', { verb: 'Timed' }),
    ],
    toolVerb,
  )
  expect(fold[0]).toEqual({ type: 'row', index: 0 })
  expect(fold[1]).toMatchObject({ type: 'group', verb: 'Wrote the reply', members: [1, 2], count: 2 })
  expect(foldSteps([dec('Chose answer: m: x')], toolVerb)[0]).toMatchObject({ verb: 'Decided', subj: '1 thing' })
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
  const g = foldSteps(list, toolVerb)[0]
  const rows = mergeDecisions(g.members, (i) => toolVerb(list[i]))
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
