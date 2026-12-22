// ── The terminal: the agent runs commands on this computer, and keeps long-running ones going (a dev server, a build, a watcher) ────────────
// Off until Settings > Terminal access is switched on (the Environment card in the chat's side panel). Every process is a Pi Durable task:
// the task record owns identity, output and history; the live child handle is only a cache for stdin and fast reads.
import { defineTool, Type } from '../../engine/define.js'
import { clip } from '../../shared/text/clip.js'
import { whenAborted } from './abortable.js'
import { isReadOnlyCommand, shapeOutput, stripAnsi } from './shellsafe.js'
import {
  createTerminal,
  getTerminal,
  listTerminals,
  MAX_TERMINAL_PROCESSES,
  stopTerminal,
  terminalId,
  terminalPlan,
  terminalRunId,
  terminalView,
  writeTerminal,
} from './terminal-task.js'
import { folderOf } from './workspace.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
// The terminal is part of the desktop app: always there (each command still asks first unless Auto is on).
export const enabled = () => true
const need = () => {}
const safeRegex = (src) => {
  try {
    return new RegExp(String(src).slice(0, 200), 'i')
  } catch {
    throw new Error(`"${clip(src, 40)}" is not a valid regular expression`)
  }
}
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

export async function list() {
  const { getAgent } = await import('./engine-host.js')
  const { harness } = await getAgent()
  return listTerminals(harness)
}

const halt = async (api, id, context) => {
  if (typeof api.abortTask === 'function') return stopTerminal(api, id, context)
  const { getAgent } = await import('./engine-host.js')
  const { harness } = await getAgent()
  return stopTerminal(harness, id, context)
}
export async function stop(id) {
  const { getAgent } = await import('./engine-host.js')
  const { harness } = await getAgent()
  return stopTerminal(harness, id)
}

const failure = (settled) => {
  const outcome = settled?.state?.outcome
  return outcome?.status === 'failed' ? outcome.error?.message || 'the terminal task failed' : ''
}
const waitTerminal = async (api, taskId, limit, context) => {
  let timer
  const stop = whenAborted(context?.abortSignal)
  try {
    const settled = await Promise.race([
      api.waitForTask(taskId, context),
      stop.promise.then(() => 'aborted'),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), limit)
      }),
    ])
    if (settled && settled !== 'aborted') return { settled, stopped: '' }
    await halt(api, terminalId(taskId), context)
    return { settled: await api.waitForTask(taskId, context), stopped: settled ? 'cancelled' : 'timeout' }
  } finally {
    clearTimeout(timer)
    stop.off()
  }
}
const terminalRunResult = (receipt, cwd, maxChars, stopped, limitSec = 0) => {
  const error = failure(receipt)
  if (error) return text({ error }, true)
  const result = receipt.state.outcome?.result || {},
    output = shapeOutput(result.output || '', Math.min(100000, maxChars || 30000)),
    exitCode = result.exitCode ?? null
  const why = stopped || result.stopped
  // a command that ran out of time says so, with what it had printed: a bare "the call failed" told a routine nothing
  if (why === 'timeout')
    return text(
      {
        error: `Timed out after ${limitSec || 'its'} s and was stopped${output.output.trim() ? `; it had printed: ${clip(output.output.trim(), 300)}` : ''}`,
        stopped: 'timeout',
        exitCode,
        cwd,
        output: output.output,
      },
      true,
    )
  return text(
    {
      exitCode,
      ...(why ? { stopped: why } : {}),
      durationMs: Math.max(0, (result.endedAt || Date.now()) - (result.startedAt || Date.now())),
      cwd,
      ...(output.truncated ? { truncated: true } : {}),
      output: output.output,
    },
    exitCode !== 0,
  )
}

// a background process is stopped by itself after an hour: nothing a chat started may run for ever
const BACKGROUND_MAX_MS = 60 * 60 * 1000
const reapLater = async (api, id, context) => {
  try {
    await delay(BACKGROUND_MAX_MS)
    if (terminalView(await getTerminal(api, id, context)).running) await halt(api, id, context)
  } catch {
    /* it ended by itself, or the app is closing */
  }
}

export const terminalTools = () => [
  defineTool({
    name: 'terminal_run',
    description:
      'Run one shell command on this computer and get its output and exit code (build, test, git, install, any program). It runs as the person, in the working folder (or home). Colour codes are removed, and a long output keeps its beginning and its END (where a failure is). env sets environment variables for this command, stdin is typed into it, and tty: true runs it in a pseudo-terminal for programs that need one. A command that only looks (ls, cat, git status, grep) runs without asking. For anything that keeps running (a server, a watcher) use terminal_start. Stops after the timeout (default 120 s).',
    parameters: Type.Object({
      command: Type.String(),
      cwd: Type.Optional(Type.String({ description: 'a folder; default the working folder, else home' })),
      timeoutSec: Type.Optional(Type.Number({ description: 'default 120, at most 900' })),
      env: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()]))),
      stdin: Type.Optional(Type.String()),
      tty: Type.Optional(Type.Boolean()),
      maxChars: Type.Optional(Type.Number({ description: 'output kept, default 30000' })),
    }),
    async execute({ command, cwd, timeoutSec, env, stdin, tty, maxChars }, api, context) {
      try {
        need()
        const dir = terminalPlan(command, cwd, { env, tty }),
          taskId = await createTerminal(
            api,
            {
              ...dir,
              mode: 'foreground',
              name: 'run',
              runId: terminalRunId(api.conversationId),
              ...(stdin == null ? {} : { stdin: String(stdin) }),
            },
            { ownership: { kind: 'task', taskId: api.taskId }, abandonOnRestart: true },
            context,
          ),
          limit = Math.min(900, timeoutSec || 120) * 1000
        const { settled, stopped } = await waitTerminal(api, taskId, limit, context)
        return terminalRunResult(settled, dir.cwd, maxChars, stopped, limit / 1000)
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
  defineTool({
    name: 'terminal_start',
    description:
      'Start a command in the background and keep it running (a dev server, a build that takes an hour, a watcher, a long download). Returns its id, and the addresses it printed (a dev server\'s URL). readyPattern (a regular expression, such as "ready|listening") makes it wait up to readyTimeoutSec (default 30) until that text appears, so the next step does not start before the server is up. Read what it prints with terminal_read, wait for text with terminal_wait, type to it with terminal_write, stop it with terminal_stop. Up to ' +
      MAX_TERMINAL_PROCESSES +
      ' at once.',
    parameters: Type.Object({
      command: Type.String(),
      name: Type.Optional(Type.String()),
      cwd: Type.Optional(Type.String()),
      env: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()]))),
      tty: Type.Optional(Type.Boolean()),
      readyPattern: Type.Optional(Type.String()),
      readyTimeoutSec: Type.Optional(Type.Number()),
    }),
    async execute({ command, name, cwd, env, tty, readyPattern, readyTimeoutSec }, api, context) {
      try {
        need()
        const re = readyPattern ? safeRegex(readyPattern) : null,
          plan = terminalPlan(command, cwd, { env, tty }),
          taskId = await createTerminal(
            api,
            { ...plan, mode: 'background', name: name || clip(command, 30), runId: terminalRunId(api.conversationId) },
            { ownership: { kind: 'conversation' }, background: true, abandonOnRestart: true },
            context,
          ),
          id = terminalId(taskId),
          until = Date.now() + (re ? Math.min(120, readyTimeoutSec || 30) * 1000 : 600)
        void reapLater(api, id, context)
        let ready = false,
          view = terminalView(await getTerminal(api, id, context))
        while (Date.now() < until && view.running) {
          if (re?.test(stripAnsi(view.output))) {
            ready = true
            break
          }
          await delay(100, context?.abortSignal)
          view = terminalView(await getTerminal(api, id, context))
        }
        const output = shapeOutput(view.output, 3000)
        return text({
          id,
          running: view.running,
          ...(re ? { ready } : {}),
          ...(view.code !== null ? { exitCode: view.code } : {}),
          urls: view.urls,
          firstOutput: output.output,
        })
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
  defineTool({
    name: 'terminal_wait',
    replay: 'safe',
    description:
      'Wait for a background process to print something (pattern: a regular expression) or to exit, up to timeoutSec (default 30, at most 300), then return what it printed since offset (or the last lines). Use it after terminal_start for a build to finish, a server to come up, or a test run to report.',
    parameters: Type.Object({
      id: Type.String(),
      pattern: Type.Optional(Type.String()),
      timeoutSec: Type.Optional(Type.Number()),
      since: Type.Optional(Type.Number({ description: 'a character offset from an earlier read' })),
    }),
    async execute({ id, pattern, timeoutSec, since }, api, context) {
      try {
        need()
        let view = terminalView(await getTerminal(api, id, context)),
          re = pattern ? safeRegex(pattern) : null,
          until = Date.now() + Math.min(300, timeoutSec || 30) * 1000,
          from = since != null ? since : view.output.length,
          why = 'timeout'
        while (Date.now() < until) {
          if (re?.test(stripAnsi(view.output.slice(from)))) {
            why = 'matched'
            break
          }
          if (!view.running) {
            why = 'exited'
            break
          }
          await delay(100, context?.abortSignal)
          view = terminalView(await getTerminal(api, id, context))
        }
        const output = shapeOutput(view.output.slice(from), 30000)
        return text({
          id,
          result: why,
          running: view.running,
          exitCode: view.code,
          offset: view.output.length,
          urls: view.urls,
          output: output.output,
        })
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
  defineTool({
    name: 'terminal_read',
    replay: 'safe',
    description:
      'What a background process has printed (the last lines, or everything after a character offset), and whether it is still running.',
    parameters: Type.Object({
      id: Type.String(),
      lines: Type.Optional(Type.Number({ description: 'how many last lines, default 60' })),
      since: Type.Optional(Type.Number({ description: 'a character offset from an earlier read' })),
    }),
    async execute({ id, lines, since }, api, context) {
      try {
        need()
        const view = terminalView(await getTerminal(api, id, context)),
          output =
            since != null
              ? view.output.slice(since)
              : view.output
                  .split('\n')
                  .slice(-Math.min(400, lines || 60))
                  .join('\n')
        return text({
          id,
          running: view.running,
          exitCode: view.code,
          offset: view.output.length,
          urls: view.urls,
          output: shapeOutput(output, 30000).output,
        })
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
  defineTool({
    name: 'terminal_write',
    description:
      'Type into a background process (its standard input), for a program that asks questions or reads lines. It does NOT run commands: to curl a server you started, use terminal_run. Add \\n to press Enter.',
    parameters: Type.Object({ id: Type.String(), input: Type.String() }),
    async execute({ id, input }, api, context) {
      try {
        need()
        return text(await writeTerminal(api, id, input, context))
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
  defineTool({
    name: 'terminal_stop',
    description: 'Stop a background process.',
    parameters: Type.Object({ id: Type.String() }),
    async execute({ id }, api, context) {
      try {
        need()
        return text(await halt(api, id, context))
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
  defineTool({
    name: 'terminal_list',
    replay: 'safe',
    description: 'The background processes: what each is, whether it runs, for how long.',
    parameters: Type.Object({}),
    async execute(_args, api, context) {
      try {
        need()
        return text({ processes: await listTerminals(api, context) })
      } catch (error) {
        return text({ error: error.message }, true)
      }
    },
  }),
]
export const TERMINAL_LABEL = {
  terminal_run: 'Run a command',
  terminal_start: 'Start a process',
  terminal_read: 'Read a process',
  terminal_write: 'Type into a process',
  terminal_stop: 'Stop a process',
  terminal_list: 'List processes',
  terminal_wait: 'Wait for a process',
}
export const terminalApproval = (name, args = {}) =>
  name === 'terminal_run'
    ? isReadOnlyCommand(args.command)
      ? ''
      : `Run on this computer: ${clip(args.command, 160)}`
    : name === 'terminal_start'
      ? `Start in the background: ${clip(args.command, 160)}`
      : name === 'terminal_write'
        ? `Type into the process ${clip(args.id, 20)}: ${clip(args.input, 60)}`
        : name === 'terminal_stop'
          ? `Stop the process ${clip(args.id, 20)}`
          : ''
export const terminalActivity = (name, args = {}) =>
  ({
    terminal_run: `Running ${clip(args.command, 70)}`,
    terminal_start: `Starting ${clip(args.command, 60)}`,
    terminal_read: `Reading ${clip(args.id, 20)}`,
    terminal_wait: `Waiting for ${clip(args.pattern || args.id, 30)}`,
    terminal_write: `Typing into ${clip(args.id, 20)}`,
    terminal_stop: `Stopping ${clip(args.id, 20)}`,
  })[name] || ''
export const terminalPreamble = () =>
  enabled()
    ? "The terminal is available: terminal_run runs one command and returns its output. To use a server you started (curl it, run a client against it) run that as a separate terminal_run: terminal_write only types into the background process's own input and never runs a command. Report only what a command printed. terminal_start keeps a long job (a build, a server, a download) running in the background: read it with terminal_read, wait for text or the end with terminal_wait, stop it with terminal_stop; give it a readyPattern so you do not go on before a server is up. Commands that only look run without asking. Do not repeat a failing command unchanged." +
      (folderOf()
        ? ` Commands run in the working folder ${folderOf()}.`
        : ' No working folder is chosen, so commands run in the home folder: never search all of it for a project (no find ~ or grep -R ~: they take minutes); if the job is about a project, ask the person to choose its folder (the folder button in the message box) or for its path.')
    : ''
