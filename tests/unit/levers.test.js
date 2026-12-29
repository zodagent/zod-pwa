import { expect, test } from 'bun:test'
import { callsOfMessages } from '../../src/client/runtime/browser-hub/habits.js'
import { nextReplay, RENDER_MAX, renderOf } from '../../src/client/runtime/browser-hub/levers.js'

const tools = ['fs_list', 'fs_read', 'zod_status', 'shell_run'].map((name) => ({ function: { name } }))
const run = (gists, extra = {}) => ({
  history: gists.map((gist) => ({ gist })),
  before: 0,
  tools,
  last: { ok: true, text: 'x' },
  outputs: [],
  ...extra,
})
const habit = {
  calls: [
    { name: 'fs_list', args: { path: '/a' } },
    { name: 'zod_status', args: {} },
  ],
}

test('callsOfMessages reads the calls of a run with their arguments, in order', () => {
  const messages = [
    { role: 'user', content: 'x' },
    { role: 'assistant', tool_calls: [{ function: { name: 'fs_list', arguments: '{"path":"/a"}' } }] },
    { role: 'tool', content: 'out' },
    {
      role: 'assistant',
      tool_calls: [
        { function: { name: 'zod_status', arguments: '' } },
        { function: { name: 'bad', arguments: '{oops' } },
      ],
    },
  ]
  expect(callsOfMessages(messages)).toEqual([
    { name: 'fs_list', args: { path: '/a' } },
    { name: 'zod_status', args: {} },
  ])
})

test('replay: the next call of the habit, only when the run is exactly its first steps and nothing failed', () => {
  expect(nextReplay(run([]), habit)).toEqual({ name: 'fs_list', args: { path: '/a' } })
  expect(nextReplay(run(['fs_list {} -> ok: a']), habit)).toEqual({ name: 'zod_status', args: {} })
  expect(nextReplay(run(['fs_list {} -> ok: a', 'zod_status {} -> ok: b']), habit)).toBeNull() // the habit is used up
  expect(nextReplay(run(['fs_read {} -> ok: a']), habit)).toBeNull() // the run went another way
  expect(nextReplay(run(['fs_list {} -> failed: no']), habit)).toBeNull() // a step failed: not replayed on
  expect(nextReplay(run([]), { seq: ['fs_list'] })).toBeNull() // names only, no arguments kept
  expect(nextReplay(run([]), null)).toBeNull()
})

test('replay: never a tool that is not on offer, that changes something, or that a rule flags', () => {
  const off = { calls: [{ name: 'fs_list', args: {} }] }
  expect(nextReplay(run([], { tools: [] }), off)).toBeNull()
  expect(nextReplay(run([]), { calls: [{ name: 'shell_run', args: { command: 'ls' } }] })).toBeNull() // not a looking-only tool
  expect(nextReplay(run([]), { calls: [{ name: 'fs_read', args: { path: '/home/me/.env' } }] })).toBeNull() // a rule flags it
})

test('render: only results that worked, looked only, came from the harness itself, and are short', () => {
  const ok = run(['zod_status {} -> ok: fine'], { outputs: ['zod_status: fine'] })
  expect(renderOf(ok)).toBe('Here is what I found:\n- zod_status: fine')
  expect(renderOf(run([], { outputs: [] }))).toBeNull() // nothing was done
  expect(
    renderOf(run(['zod_status {} -> failed: x'], { outputs: ['zod_status: x'], last: { ok: false, text: 'x' } })),
  ).toBeNull()
  expect(
    renderOf(
      run(['zod_status {} -> ok: a', 'zod_status {} -> failed: b', 'zod_status {} -> ok: c'], {
        outputs: ['zod_status: c'],
      }),
    ),
  ).toBeNull() // an earlier failure
  expect(renderOf(run(['fs_read {} -> ok: a'], { outputs: ['fs_read: a'] }))).toBeNull() // text from a file is from outside
  expect(renderOf(run(['shell_run {} -> ok: a'], { outputs: ['shell_run: a'] }))).toBeNull() // changes something
  expect(renderOf(run(['zod_status {} -> ok: a'], { outputs: ['x'.repeat(RENDER_MAX)] }))).toBeNull() // too long
})
