import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTasks } from '../../../src/engine/tasks.js'

// the same command-task behaviour the Pi tests pin, on the native task runtime
const dir = mkdtempSync(join(tmpdir(), 'zod-ntask-'))
const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB, ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
const ctx = undefined
let P, harness, api

const plan = (command, timeoutSec = 10) => ({
  command,
  bin: process.platform === 'win32' ? 'cmd' : 'bash',
  args: process.platform === 'win32' ? ['/c', command] : ['-lc', command],
  cwd: dir,
  env: {},
  detached: process.platform !== 'win32',
  timeoutSec,
})
const ownership = () => ({ ownership: { kind: 'conversation', conversationId: 1 }, abandonOnRestart: true })

beforeAll(async () => {
  P = await import('../../../src/server/agent/process-task.js')
  harness = createTasks({ dir: join(dir, 'tasks'), definitions: [P.ProcessTask] })
  api = {
    conversationId: 1,
    commit: harness.commit,
    getTask: harness.getTask,
    waitForTask: harness.waitForTask,
    abortTask: harness.abortTask,
  }
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('foreground commands run concurrently and retain their own results', async () => {
  const startedAt = Date.now()
  const [a, b] = await Promise.all([
    P.runProcess(api, plan('sleep 0.2; echo A'), ownership(), ctx),
    P.runProcess(api, plan('sleep 0.2; echo B'), ownership(), ctx),
  ])
  expect(Date.now() - startedAt).toBeLessThan(900)
  expect(a.settled.state.outcome.result.output.trim()).toBe('A')
  expect(b.settled.state.outcome.result.output.trim()).toBe('B')
})

test('cancelling a command terminates its detached descendants', async () => {
  const id = await P.createProcess(api, plan('sleep 30 & echo $! > child.pid; wait'), ownership(), ctx)
  let task
  for (let i = 0; i < 100; i++) {
    task = await P.getProcess(api, id, ctx)
    if (task.state.checkpoint?.phase === 'run') break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  expect(task.state.checkpoint.phase).toBe('run')
  for (let i = 0; i < 100 && !existsSync(join(dir, 'child.pid')); i++)
    await new Promise((resolve) => setTimeout(resolve, 20))
  const child = Number(readFileSync(join(dir, 'child.pid'), 'utf8').trim())
  expect(child).toBeGreaterThan(0)
  const settled = await P.stopProcess(api, id, ctx)
  expect(settled.state.outcome).toMatchObject({ status: 'aborted', reason: 'cancelled' })
  let gone = false
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(child, 0)
      const stat = readFileSync(`/proc/${child}/stat`, 'utf8')
      if (stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')) gone = true
    } catch {
      gone = true
    }
    if (gone) break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  expect(gone).toBe(true)
})

test('a command timeout is durable and reports why it stopped', async () => {
  const { settled, stopped } = await P.runProcess(api, plan('sleep 30', 0.1), ownership(), ctx)
  expect(stopped).toBe('timeout')
  expect(settled.state.outcome).toMatchObject({ status: 'aborted', result: { stopped: 'cancelled' } })
})

test('a command cut off by a restart is ended, never left running, and says why', async () => {
  const id = await P.createProcess(api, plan('sleep 30'), ownership(), ctx)
  for (let i = 0; i < 100 && (await P.getProcess(api, id, ctx)).state.checkpoint?.phase !== 'run'; i++)
    await new Promise((resolve) => setTimeout(resolve, 20))
  const again = createTasks({ dir: join(dir, 'tasks'), definitions: [P.ProcessTask] }) // the next start reads the same files
  expect(await again.settleAfterRestart()).toBeGreaterThan(0)
  const task = await again.getTask(id)
  expect(task.state.outcome).toMatchObject({ status: 'aborted', reason: 'restart' })
})

test('a task that throws ends as failed with its message', async () => {
  const Boom = {
    definition: {
      name: 'test.boom',
      initial: () => ({ phase: 'start' }),
      phases: {
        start: async () => {
          throw new Error('nope')
        },
      },
    },
  }
  const h = createTasks({ dir: join(dir, 'tasks2'), definitions: [Boom] })
  const id = await h.commit((tx) => tx.createTask(Boom, {}, {}))
  expect((await h.waitForTask(id)).state.outcome).toMatchObject({ status: 'failed', error: { message: 'nope' } })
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
