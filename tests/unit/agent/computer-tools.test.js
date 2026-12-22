import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'zod-computer-tools-'))
const was = {
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR,
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
}
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_CONFIG_DIR = join(dir, 'config')
process.env.ZOD_AGENT_DB = join(dir, 'agent')
let T
let registry
let files
beforeAll(async () => {
  T = await import('../../../src/server/agent/computer-tools.js')
  ;({ registry } = await import('../../../src/server/capability/bridge.js'))
  files = await import('../../../src/server/core/files.js')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('the actions are in the registry with the right risk', () => {
  expect(registry.get('computer.status').risk).toBe('read')
  for (const n of ['screenshot', 'click', 'move', 'type', 'key', 'scroll'])
    expect(registry.get(`computer.${n}`).risk).toBe('external')
  expect(registry.get('computer.setup').risk).toBe('exec')
})

test('the first use asks once, naming what it is; setting up always names every change', () => {
  const first = T.computerApproval('computer_click', { x: 10.2, y: 20, label: 'Save' })
  expect(first).toContain('You are asked this once')
  expect(first).toContain('Click at 10, 20 on your screen (Save)')
  expect(T.computerApproval('computer_status')).toBe('')
  expect(T.computerApproval('computer_setup', {})).toBe('')
  expect(T.computerApproval('computer_setup', { apply: ['nothing-here'] })).toContain('Set up this computer')
})

test('after the permission is given nothing asks again', async () => {
  const { decisionPath } = await import('../../../src/server/core/data-root.js')
  files.writeJson(decisionPath('computer.json'), { granted: true })
  expect(T.computerApproval('computer_click', { x: 1, y: 1 })).toBe('')
  expect(T.computerApproval('computer_type', { text: 'hello' })).toBe('')
  expect(T.computerApproval('computer_setup', { apply: ['x'] })).toContain('Set up this computer')
})

test('switching it off takes the permission back and refuses everything', async () => {
  const { updateSettings } = await import('../../../src/server/core/settings.js')
  updateSettings((s) => ({ ...s, computerControl: false }))
  expect(T.computerApproval('computer_click', { x: 1, y: 1 })).toBe('')
  expect(T.computerPreamble()).toBe('')
  const shot = T.governedComputer().find((t) => t.name === 'computer_screenshot')
  expect(JSON.stringify(await shot.execute({}))).toContain('Computer control is off')
  const { decisionPath } = await import('../../../src/server/core/data-root.js')
  expect(files.readJson(decisionPath('computer.json'), {}).granted).toBe(false)
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_CONFIG_DIR', was.ZOD_CONFIG_DIR],
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
