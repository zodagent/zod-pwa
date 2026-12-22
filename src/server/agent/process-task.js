import { BACKGROUND_CONTEXT } from '../../engine/context.js'
import { defineTask } from '../../engine/define.js'
import { admitNormalOperation } from '../core/maintenance.js'
import { whenAborted } from './abortable.js'
import {
  beginProcess,
  killRecordedProcess,
  processCwd,
  processEnv,
  processes,
  processStamp,
  terminateProcess,
} from './process.js'

const ctx = BACKGROUND_CONTEXT
export const PROCESS_KIND = 'zod.process'
export const MAX_PROCESSES = 32
const live = (task) => ['pending', 'running', 'waiting'].includes(task.state.status)

export async function executionApi(api) {
  if (api?.commit && api?.waitForTask) return api
  const { getAgent } = await import('./engine-host.js')
  const { harness } = await getAgent()
  const conversation = await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx)
  return {
    conversationId: conversation.id,
    commit: conversation.commit.bind(conversation),
    waitForTask: harness.waitForTask.bind(harness),
    getTask: harness.getTask.bind(harness),
    abortTask: harness.abortTask.bind(harness),
  }
}

export async function createProcess(api, plan, options, context = ctx) {
  const release = admitNormalOperation()
  try {
    return await api.commit(async (tx) => {
      const page = await tx.scanTasks({ kind: PROCESS_KIND, order: 'descending' }, 1000)
      if (page.items.filter(live).length >= MAX_PROCESSES) throw new Error('too many commands are running')
      return tx.createTask(ProcessTask, plan, options)
    }, context)
  } finally {
    release()
  }
}

export async function getProcess(api, id, context = ctx) {
  const task = await api.getTask(id, context)
  if (!task || task.kind !== PROCESS_KIND) throw new Error(`no command task ${id}`)
  return task
}

export async function stopProcess(api, id, context = ctx) {
  await api.abortTask(id, context)
  return api.waitForTask(id, context)
}

export async function runProcess(api, plan, options, context = ctx) {
  if (context?.abortSignal?.aborted) throw new Error('cancelled')
  const taskId = await createProcess(api, plan, { abandonOnRestart: true, ...options }, context)
  let timer
  const stop = whenAborted(context?.abortSignal)
  try {
    const settled = await Promise.race([
      api.waitForTask(taskId, context),
      stop.promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), Math.max(1, Math.min(600, Number(plan.timeoutSec) || 120)) * 1000)
      }),
    ])
    if (settled && settled !== 'aborted') return { settled, stopped: '' }
    await stopProcess(api, taskId, context)
    return { settled: await api.waitForTask(taskId, context), stopped: settled ? 'cancelled' : 'timeout' }
  } finally {
    clearTimeout(timer)
    stop.off()
  }
}

export async function runCommand(api, bin, args, { cwd, env, stdin, timeoutSec, context = ctx, options } = {}) {
  const { settled, stopped } = await runProcess(
    api,
    {
      bin,
      args,
      command: [bin, ...args].join(' '),
      cwd: processCwd(cwd),
      env: processEnv(env),
      detached: process.platform !== 'win32',
      ...(stdin == null ? {} : { stdin: String(stdin) }),
      timeoutSec,
    },
    options,
    context,
  )
  const outcome = settled.state.outcome,
    result = outcome?.result || {},
    output = String(result.output || '')
  return {
    ok: outcome?.status === 'completed' && result.exitCode === 0,
    code: outcome?.status === 'completed' ? result.exitCode : null,
    out: output.trim(),
    err:
      outcome?.error?.message || (outcome?.status === 'completed' ? '' : result.stopped || outcome?.reason || 'failed'),
    stopped,
  }
}

export const ProcessTask = defineTask({
  name: PROCESS_KIND,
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
        terminateProcess(entry)
        processes.delete(runtime.taskId)
        throw error
      }
    },
    run: async (task, runtime, context) => {
      const entry = processes.get(runtime.taskId)
      if (!entry)
        return runtime.commit(
          () => ({ status: 'terminal', outcome: { status: 'failed', error: { message: 'command process was lost' } } }),
          context,
        )
      const stop = () => terminateProcess(entry)
      runtime.signal.addEventListener('abort', stop, { once: true })
      if (runtime.signal.aborted) stop()
      let output = ''
      try {
        while (entry.code === undefined) {
          await new Promise((resolve) => setTimeout(resolve, runtime.signal.aborted ? 0 : 100))
          if (runtime.signal.aborted) return
          if (entry.buf !== output) {
            output = entry.buf
            await runtime.commit(
              () => ({ status: 'running', checkpoint: { ...task.state.checkpoint, phase: 'run', output } }),
              context,
            )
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
        processes.delete(runtime.taskId)
      } finally {
        runtime.signal.removeEventListener('abort', stop)
      }
    },
  },
  abort: async (task, runtime, context) => {
    const entry = processes.get(task.id),
      checkpoint = task.state.checkpoint || {},
      restart = task.abortReason === 'restart'
    if (entry) {
      terminateProcess(entry)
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
    processes.delete(task.id)
  },
})
