import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTasks } from '../../../src/engine/tasks.js'

// the terminal tools on the native task runtime
const dir = mkdtempSync(join(tmpdir(), 'zod-term-'))
const was = {
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR,
}
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_CONFIG_DIR = join(dir, 'config')

let db, T, TT, harness, api

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  T = await import('../../../src/server/agent/terminal.js')
  TT = await import('../../../src/server/agent/terminal-task.js')
  harness = createTasks({ dir: join(dir, 'tasks'), definitions: [TT.TerminalTask] })
  api = {
    conversationId: 1,
    commit: harness.commit,
    getTask: harness.getTask,
    waitForTask: harness.waitForTask,
    abortTask: harness.abortTask,
    createTask: (def, input, options) => harness.commit((tx) => tx.createTask(def, input, options)),
  }
})

afterAll(() => {
  try {
    db.saveSettings({})
  } catch {}
  rmSync(dir, { recursive: true, force: true })
})

const run = async (name, args, context = {}) => {
  const tool = T.terminalTools().find((item) => item.name === name)
  const result = await tool.execute(args, api, context)
  return { isError: !!result.isError, ...JSON.parse(result.output[0].text) }
}
const call = (name, args = {}) => run(name, args)

test('the terminal is always there: it runs a command with its folder, environment and exit code', async () => {
  const r = await call('terminal_run', {
    command: 'echo "$GREETING from $(pwd)"; exit 3',
    cwd: dir,
    env: { GREETING: 'hello' },
  })
  expect(r).toMatchObject({ exitCode: 3, isError: true })
  expect(r.output).toContain(`hello from ${realpathSync(dir)}`)
  expect(typeof r.durationMs).toBe('number')
})

test('stdin reaches the program, and bad environment names are ignored', async () => {
  const r = await call('terminal_run', {
    command: 'cat; echo "[$(printenv BAD-NAME)]"',
    stdin: 'typed in\n',
    env: { 'BAD-NAME': 'x' },
  })
  expect(r.output).toContain('typed in')
  expect(r.output).toContain('[]')
})

test('a long output keeps its end, where the failure is', async () => {
  const r = await call('terminal_run', {
    command: 'seq 1 20000; echo "FAILED: the real error"; exit 1',
    maxChars: 2000,
  })
  expect(r.truncated).toBe(true)
  expect(r.output).toContain('FAILED: the real error')
  expect(r.output).toContain('left out of the middle')
  expect(r.output.length).toBeLessThan(2400)
})

test('a command that runs too long is stopped by its durable task', async () => {
  const r = await call('terminal_run', { command: 'sleep 20', timeoutSec: 1 })
  expect(r.stopped).toBe('timeout')
  expect(r.error).toMatch(/^Timed out after 1 s and was stopped/) // it says what happened, not just that the call failed
  const listed = await call('terminal_list')
  expect(listed.processes[0]).toMatchObject({ running: false, code: null })
})

test('tty: true gives the program a terminal', async () => {
  const plain = await call('terminal_run', { command: 'if [ -t 1 ]; then echo TTY; else echo PIPE; fi' })
  expect(plain.output).toContain('PIPE')
  const withTty = await call('terminal_run', { command: 'if [ -t 1 ]; then echo TTY; else echo PIPE; fi', tty: true })
  const hasScript = Bun.spawnSync(['which', 'script']).exitCode === 0
  expect(withTty.output).toContain(hasScript ? 'TTY' : 'PIPE')
})

test('a background server is waited for until it is ready, read, written, stopped and kept in history', async () => {
  const s = await call('terminal_start', {
    command: 'sleep 0.4; echo "  Local: http://localhost:4321/"; sleep 30',
    name: 'dev',
    readyPattern: 'Local:',
    readyTimeoutSec: 10,
  })
  expect(s).toMatchObject({ running: true, ready: true })
  expect(s.urls).toEqual(['http://localhost:4321/'])
  const none = await call('terminal_wait', { id: s.id, pattern: 'never-printed', timeoutSec: 1 })
  expect(none.result).toBe('timeout')
  expect((await call('terminal_read', { id: s.id })).output).toContain('Local:')
  await call('terminal_write', { id: s.id, input: 'x\n' })
  await call('terminal_stop', { id: s.id })
  const ended = await call('terminal_wait', { id: s.id, timeoutSec: 6 })
  expect(ended.result).toBe('exited')
  const listed = await call('terminal_list')
  expect(listed.processes.find((p) => p.id === s.id).running).toBe(false)
  expect((await call('terminal_start', { command: 'true', readyPattern: '(' })).error).toMatch(
    /not a valid regular expression/,
  )
})

test('stopping the run stops its foreground terminal child', async () => {
  const ac = new AbortController()
  const pending = run('terminal_run', { command: 'sleep 30', timeoutSec: 60 }, { abortSignal: ac.signal })
  let terminal
  for (let i = 0; i < 100; i++) {
    const page = await harness.commit((tx) => tx.scanTasks({ kind: TT.TERMINAL_KIND, order: 'descending' }, 1))
    terminal = page.items[0]
    if (terminal?.input.mode === 'foreground' && terminal.state.checkpoint?.phase === 'run') break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  expect(terminal?.state.checkpoint?.phase).toBe('run')
  ac.abort()
  await pending
  const settled = await harness.waitForTask(terminal.id)
  expect(settled.state.outcome).toMatchObject({ status: 'aborted' })
  expect((await call('terminal_read', { id: TT.terminalId(terminal.id) })).running).toBe(false)
})

test('a terminal cut off by a restart is ended and never run again', async () => {
  const started = await call('terminal_start', { command: 'echo ran >> ran.txt; sleep 30', name: 'restart-me' })
  const again = createTasks({ dir: join(dir, 'tasks'), definitions: [TT.TerminalTask] }) // the next start reads the same files
  expect(await again.settleAfterRestart()).toBeGreaterThan(0)
  const task = await again.getTask(TT.terminalTaskId(started.id))
  expect(task.state.outcome).toMatchObject({ status: 'aborted', reason: 'restart' })
})

test('a command that only looks runs without asking; one that changes something asks', () => {
  expect(T.terminalApproval('terminal_run', { command: 'git status && ls' })).toBe('')
  expect(T.terminalApproval('terminal_run', { command: 'rm -rf build' })).toMatch(/^Run on this computer/)
  expect(T.terminalApproval('terminal_start', { command: 'ls' })).toMatch(/^Start in the background/)
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_CONFIG_DIR', was.ZOD_CONFIG_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
