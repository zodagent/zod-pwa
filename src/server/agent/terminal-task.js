import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { BACKGROUND_CONTEXT } from '../../engine/context.js'
import { defineTask } from '../../engine/define.js'
import { clip } from '../../shared/text/clip.js'
import { admitNormalOperation } from '../core/maintenance.js'
import { appSettings } from '../core/settings.js'
import { backendCommand } from './backends.js'
import { chatOf } from './conversation-map.js'
import {
  beginProcess,
  killRecordedProcess,
  processEnv,
  processStamp,
  processes as procs,
  terminateProcess as terminateChild,
} from './process.js'
import { urlsIn } from './shellsafe.js'
import { expand, folderOf } from './workspace.js'

const ctx = BACKGROUND_CONTEXT
export const TERMINAL_KIND = 'zod.terminal'
export const MAX_TERMINAL_PROCESSES = 8

const delay = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })

const cwdOf = (cwd) => {
  const dir = cwd ? resolve(expand(cwd)) : folderOf() || homedir()
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`no such folder: ${dir}`)
  return dir
}
const shell = (command) => (process.platform === 'win32' ? ['cmd', ['/c', command]] : ['bash', ['-lc', command]])
const haveCmd = (command) => {
  try {
    return spawnSync(process.platform === 'win32' ? 'where' : 'which', [command], { encoding: 'utf8' }).status === 0
  } catch {
    return false
  }
}
const ttyShell = (command) =>
  process.platform === 'linux'
    ? ['script', ['-qefc', command, '/dev/null']]
    : process.platform === 'darwin'
      ? ['bash', ['-c', 'exec script -q /dev/null bash -lc "$0" < <(cat)', command]]
      : null

export function terminalPlan(command, cwd, { env, tty } = {}) {
  const dir = cwdOf(cwd)
  let remote = null,
    setupError = ''
  try {
    remote = backendCommand(command, { cwd: dir, settings: appSettings() })
  } catch (error) {
    setupError = error.message
  }
  const [bin, args] = setupError
    ? shell(`echo ${JSON.stringify(setupError)} >&2; exit 2`)
    : remote
      ? [remote.bin, remote.args]
      : (tty && haveCmd('script') && ttyShell(command)) || shell(command)
  return { command: String(command), cwd: dir, env: processEnv(env), bin, args, detached: process.platform !== 'win32' }
}

const checkpointOf = (task) => task.state.checkpoint || {}
const resultOf = (task) => task.state.outcome?.result
const isLive = (task) => ['pending', 'running', 'waiting'].includes(task.state.status)
const outputOf = (task) => resultOf(task)?.output ?? checkpointOf(task).output ?? procs.get(task.id)?.buf ?? ''

export const terminalTaskId = (id) => {
  const match = /^p([1-9]\d*)$/.exec(String(id || ''))
  const value = match ? Number(match[1]) : 0
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`no process "${id}"; terminal_list shows them`)
  return value
}
export const terminalId = (taskId) => `p${taskId}`

export const terminalSummary = (task) => {
  const checkpoint = checkpointOf(task),
    result = resultOf(task),
    output = outputOf(task),
    startedAt = checkpoint.startedAt || task.startedAt || Date.now(),
    endedAt = result?.endedAt || task.endedAt || Date.now()
  return {
    id: terminalId(task.id),
    name: task.input.name || clip(task.input.command, 30),
    command: clip(task.input.command, 120),
    cwd: task.input.cwd,
    running: isLive(task),
    code: result?.exitCode ?? null,
    seconds: Math.round((endedAt - startedAt) / 1000),
    lines: output.split('\n').length,
    urls: urlsIn(output),
    chat: task.input.runId || '', // the chat that started it: the Context panel lists only the chat's own tasks
  }
}

export const terminalView = (task) => ({ ...terminalSummary(task), output: outputOf(task) })

export async function getTerminal(api, id, context = ctx) {
  const task = await api.getTask(terminalTaskId(id), context)
  if (!task || task.kind !== TERMINAL_KIND) throw new Error(`no process "${id}"; terminal_list shows them`)
  return task
}

export async function listTerminals(api, context = ctx) {
  const page = await api.commit((tx) => tx.scanTasks({ kind: TERMINAL_KIND, order: 'descending' }, 200), context)
  return page.items.map(terminalSummary)
}

export async function createTerminal(api, input, options, context = ctx) {
  const release = admitNormalOperation()
  try {
    return await api.commit(async (tx) => {
      const page = await tx.scanTasks({ kind: TERMINAL_KIND, order: 'descending' }, 1000)
      if (page.items.filter(isLive).length >= MAX_TERMINAL_PROCESSES)
        throw new Error('too many processes are running: stop one first (terminal_list)')
      return tx.createTask(TerminalTask, input, options)
    }, context)
  } finally {
    release()
  }
}

export async function writeTerminal(api, id, input, context = ctx) {
  const task = await getTerminal(api, id, context)
  const entry = procs.get(task.id)
  if (!isLive(task) || !entry || entry.code !== undefined) throw new Error(`process "${id}" is not running`)
  entry.child.stdin.write(String(input))
  return { sent: String(input).length }
}

export const TerminalTask = defineTask({
  name: TERMINAL_KIND,
  version: 1,
  initial: () => ({ phase: 'start' }),
  phases: {
    start: async (task, runtime, context) => {
      const entry = beginProcess(runtime.taskId, task.input)
      const checkpoint = {
        phase: 'run',
        output: '',
        startedAt: entry.startedAt,
        pid: entry.child.pid,
        pgid: entry.pgid,
        stamp: processStamp(entry.child.pid),
      }
      try {
        await runtime.commit(() => ({ status: 'running', checkpoint }), context)
      } catch (error) {
        terminateChild(entry)
        procs.delete(runtime.taskId)
        throw error
      }
    },
    run: async (task, runtime, context) => {
      const entry = procs.get(runtime.taskId)
      if (!entry)
        return runtime.commit(
          () => ({
            status: 'terminal',
            outcome: { status: 'failed', error: { message: 'terminal process was lost' } },
          }),
          context,
        )
      const stop = () => terminateChild(entry)
      runtime.signal.addEventListener('abort', stop, { once: true })
      if (runtime.signal.aborted) stop()
      let output = ''
      try {
        while (entry.code === undefined) {
          await delay(runtime.signal.aborted ? 0 : 250, runtime.signal)
          if (runtime.signal.aborted) return
          if (entry.buf !== output) {
            output = entry.buf
            await runtime.commit(() => ({ status: 'running', checkpoint: { ...checkpointOf(task), output } }), context)
          }
        }
        if (runtime.signal.aborted) return
        const result = {
          exitCode: entry.code,
          output: entry.buf,
          startedAt: entry.startedAt,
          endedAt: entry.endedAt || Date.now(),
        }
        await runtime.commit(() => ({ status: 'terminal', outcome: { status: 'completed', result } }), context)
        procs.delete(runtime.taskId)
      } finally {
        runtime.signal.removeEventListener('abort', stop)
      }
    },
  },
  abort: async (task, runtime, context) => {
    const entry = procs.get(task.id),
      checkpoint = checkpointOf(task),
      restart = task.abortReason === 'restart'
    if (entry) {
      terminateChild(entry)
      await entry.closed
    } else await killRecordedProcess(checkpoint)
    const result = {
      exitCode: null,
      output: entry?.buf ?? checkpoint.output ?? '',
      startedAt: entry?.startedAt ?? checkpoint.startedAt ?? task.startedAt ?? Date.now(),
      endedAt: entry?.endedAt || Date.now(),
      stopped: restart ? 'restart' : 'cancelled',
    }
    await runtime.commit(
      () => ({ status: 'terminal', outcome: { status: 'aborted', reason: restart ? 'restart' : 'cancelled', result } }),
      context,
    )
    procs.delete(task.id)
  },
})

export async function stopTerminal(api, id, context = ctx) {
  const taskId = terminalTaskId(id),
    task = await api.getTask(taskId, context)
  if (!task || task.kind !== TERMINAL_KIND) throw new Error(`no process "${id}"`)
  if (!isLive(task)) return { stopped: id }
  await api.abortTask(taskId, context)
  await api.waitForTask(taskId, context)
  return { stopped: id }
}

export async function stopTerminalsForRun(runId) {
  if (!runId) return 0
  const { getAgent } = await import('./engine-host.js')
  const { harness } = await getAgent()
  const page = await harness.commit((tx) => tx.scanTasks({ kind: TERMINAL_KIND, order: 'descending' }, 1000), ctx)
  const live = page.items.filter((task) => isLive(task) && task.input.runId === runId)
  for (const task of live) await harness.abortTask(task.id, ctx)
  return live.length
}

export const terminalRunId = (conversationId) => chatOf(conversationId)
