// The terminal tools, declared on the capability kernel: a risk, a card and a record for every call.
import { expect, test } from 'bun:test'
import { extraApprovalFor } from '../../src/server/agent/core-tools.js'
import { terminalApproval, terminalTools } from '../../src/server/agent/terminal.js'
import { setPolicy } from '../../src/server/agent/tool-policy.js'
import { registry } from '../../src/server/capability/bridge.js'
import { DECLARED, familyApproval, governedTerminal, isFamily } from '../../src/server/capability/families.js'

test('every terminal tool is declared, and nothing declared is gone', () => {
  const names = terminalTools().map((t) => t.name)
  expect(names.filter((n) => !DECLARED[n])).toEqual([]) // a new tool without a risk is a mistake this catches
  expect(Object.keys(DECLARED).filter((n) => !names.includes(n))).toEqual([])
})

test('the model sees the same tools as before: names, descriptions, schemas and replay are untouched', () => {
  const plain = terminalTools()
  const governed = governedTerminal()
  expect(governed.map((t) => t.name)).toEqual(plain.map((t) => t.name))
  expect(governed.map((t) => t.description)).toEqual(plain.map((t) => t.description))
  expect(governed.map((t) => t.replay)).toEqual(plain.map((t) => t.replay))
  expect(JSON.stringify(governed.map((t) => t.parameters))).toBe(JSON.stringify(plain.map((t) => t.parameters)))
})

test('the card says the same thing as the terminal writes, and read-only commands ask no one', async () => {
  const calls = [
    ['terminal_run', { command: 'ls' }],
    ['terminal_run', { command: 'npm install' }],
    ['terminal_start', { command: 'bun run dev' }],
    ['terminal_write', { id: 't1', input: 'y' }],
    ['terminal_stop', { id: 't1' }],
    ['terminal_read', { id: 't1' }],
  ]
  for (const [name, args] of calls) expect(await extraApprovalFor(name, args)).toBe(terminalApproval(name, args))
  expect(await extraApprovalFor('terminal_run', { command: 'ls' })).toBe('')
  expect(await extraApprovalFor('terminal_run', { command: 'npm install' })).toContain('Run on this computer')
})

test('declared risks: reads run free, commands are never read', () => {
  const risk = (n) => registry.list().find((c) => c.tool === n)?.risk
  expect(['terminal_read', 'terminal_list', 'terminal_wait'].map(risk)).toEqual(Array(3).fill('read'))
  expect([risk('terminal_run'), risk('terminal_start')]).toEqual(['exec', 'exec'])
  expect(isFamily('terminal_run')).toBe(true)
  expect(isFamily('browser_click')).toBe(false)
  expect(registry.lint().filter((p) => p.level === 'error')).toEqual([])
})

test("the user's setting still wins: ask makes even a read ask, and the card says so", () => {
  setPolicy({ terminal_list: 'ask' })
  expect(familyApproval('terminal_list', {})).toBe('use terminal_list')
  setPolicy({ terminal_list: '' })
  expect(familyApproval('terminal_list', {})).toBe('')
})
