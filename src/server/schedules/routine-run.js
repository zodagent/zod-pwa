// ── Where routines meet a chat run ──────────────────────────────────────────────────────────────────────────────────────────────────
// Three small doors the run engine calls: before the model (prompt.submit, and a slash command a mode answers itself), and after the
// answer (turn.complete). Each returns at once when no routine handles the event, and a routine that fails is skipped, so a chat never breaks on one.
import { runHook } from './routine-hooks.js'

/** Say one answer in the chat without calling the model (the same events a model's answer makes), after the person's own line. */
function say(req, emit, text) {
  const mid = `mode-${Date.now()}`
  if (req.prompt && !req.userMsgRecorded)
    emit({
      kind: 'user_msg',
      runId: req.runId,
      msg: {
        mid: `u${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: String(req.prompt),
        time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }),
        senderId: 'human',
        senderName: 'You',
      },
    })
  emit({
    kind: 'msg_start',
    runId: req.runId,
    msg: {
      mid,
      role: 'assistant',
      text: '',
      time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      streaming: true,
      toolRuns: [],
      senderId: 'assistant',
      senderName: 'Zod',
    },
  })
  emit({ kind: 'token', runId: req.runId, mid, text })
  emit({ kind: 'msg_end', runId: req.runId, mid })
  emit({ kind: 'done', runId: req.runId })
}

const COMMAND = /^\/([a-z][a-z0-9_-]{0,30})(?:\s+([\s\S]*))?$/

/**
 * What the routines that are on do with a prompt before the model sees it. -> { req } to go on (words rewritten, more to read), or
 * { done: true } when a routine answered or stopped it (the reason is said in the chat, and the model is not called).
 */
export async function applyRoutinesToPrompt(req, emit) {
  const prompt = String(req.prompt ?? '')
  if (!prompt || /^(cronrun|qrun)-/.test(String(req.runId))) return { req }
  const cmd = COMMAND.exec(prompt.trim())
  if (cmd) {
    const r = await runHook('command.run', { command: cmd[1], args: (cmd[2] || '').trim() })
    if (r) {
      say(req, emit, r.deny ? `Stopped by a routine: ${r.deny}` : r.text || 'Done.')
      return { done: true, text: r.text || '' }
    }
  }
  const r = await runHook('prompt.submit', { text: prompt })
  if (!r) return { req }
  if (r.deny) {
    say(req, emit, `Stopped by a routine: ${r.deny}`)
    return { done: true, text: r.deny }
  }
  return {
    req: {
      ...req,
      ...(r.rewrite ? { prompt: r.rewrite.text } : {}),
      ...(r.context ? { context: [req.context, r.context].filter(Boolean).join('\n\n') } : {}),
    },
  }
}

/** After a run: let the routines that are on see how it went (what it asks for, such as a toast or a panel, is kept for the window). */
export function routinesAfterRun({ runId, taskName, ok = true, prompt, answer, toolCount, ms }) {
  const turn = { prompt: String(prompt ?? '').slice(0, 500), answer: String(answer ?? ''), tools: toolCount, ms }
  const routine = /^cronrun-/.test(String(runId))
  // a routine's run is a turn too; it also gets its own event, with the routine's name and whether it worked
  runHook('turn.complete', turn)
    .then(() => (routine ? runHook('routine.done', { routine: String(taskName ?? ''), ok, ...turn }) : null))
    .then(() => runHook('ui.panel', {}))
    .catch(() => {})
}
