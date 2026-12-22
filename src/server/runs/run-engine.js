// Zod Agent - run engine. Every chat, task run and cron run goes to the agent (the decision model decides, a linked model writes what it asks).
// A model linked in Settings (OpenRouter by default, or any OpenAI-compatible address) is asked to write and to decide; with none linked the chat says so.
//
// Event protocol (what the UI renders):
//   { kind:'msg_start', runId, msg }     { kind:'token', runId, mid, text }     { kind:'thinking', runId, mid, text }
//   { kind:'tool_start', runId, mid, run }   { kind:'tool_end', runId, mid, rid, patch }   { kind:'msg_end', runId, mid }
//   { kind:'signal', runId, signal }     { kind:'confirm', ... } (from the hub)   { kind:'error', runId, text }   { kind:'done', runId }

import { isMainThread } from 'node:worker_threads'
import { classifyError } from '../agent/fallback.js'
import { agentConfig, agentFirst } from '../agent/provider.js'
import { wrapEmitWithPersistence } from '../chat/chat-persist.js'
import { createLogger } from '../core/logger.js'
import { addNotification } from '../core/notifications.js'
import { applyRoutinesToPrompt, routinesAfterRun } from '../schedules/routine-run.js'

const log = createLogger('Engine')

// ── An agent's step list ──
// An agent's step list is written in words: its instructions and its steps, in order, go to the linked model as one request.
const stepTexts = (req) =>
  (Array.isArray(req.steps) ? req.steps : [])
    .map((s) => String((s && (s.content || s.prompt)) || '').trim())
    .filter(Boolean)
async function stepsAsRun(req, rawEmit) {
  const lines = stepTexts(req),
    name = req.taskName || 'agent'
  const say = (text) => {
    const emit = wrapEmitWithPersistence(req.runId, rawEmit),
      mid = `steps-${Date.now()}`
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
  if (!lines.length) {
    say(`The agent "${name}" has no steps yet.`)
    return { done: true, text: '' }
  }
  if (!(isMainThread && agentFirst(req.settings))) {
    const text =
      'The agent "' +
      name +
      '" has steps written in words, and those need a model. [Link one in Settings › Model provider](#zod-search=in%3Amodel).'
    say(text)
    return { done: true, text }
  }
  const prompt =
    'Act as the agent "' +
    name +
    '".\n\nDo these steps in order, each fully before the next, and finish with what was done:\n' +
    lines.map((l, i) => `${i + 1}. ${l}`).join('\n')
  return { req: { ...req, mode: 'chat', prompt, userMsgRecorded: true } }
}

export async function runChat(req, rawEmit, ctrl, hostCall) {
  // an agent's step list: handed to the model as one request
  if (req && req.mode === 'steps') {
    const out = await stepsAsRun(req, rawEmit)
    if (out.done) return out.text
    req = out.req
  }
  // a routine that is on may answer a slash command itself, stop a prompt, or reword it (schedules/routine-run.js)
  const routineGate = await applyRoutinesToPrompt(req, wrapEmitWithPersistence(req.runId, rawEmit))
  if (routineGate.done) return routineGate.text
  req = routineGate.req
  const { runId, prompt, mode, taskName } = req
  const persisted = wrapEmitWithPersistence(runId, rawEmit)
  let answerText = ''
  let toolCount = 0
  const startedAt = Date.now()
  const emit = (e) => {
    if (e.kind === 'tool_end') toolCount++
    if (e.kind === 'token' && answerText.length < 1500) answerText += e.text || ''
    return persisted(e)
  }
  let nameIt = false
  // the app's own composer adds what the person typed before it asks for the run; any other caller (the API, a script) gets it recorded here
  // (always: it is saved once, so a message the window did not manage to save is still in the chat after a reload)
  // `userMsgRecorded`: the caller put the line in the chat itself (a message the agent left itself, with its own sender)
  if (prompt && !req.userMsgRecorded && !/^(cronrun|qrun)-/.test(String(runId))) {
    emit({
      kind: 'user_msg',
      runId,
      msg: {
        mid: `u${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: String(prompt),
        time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }),
        senderId: 'human',
        senderName: 'You',
      },
    })
  }
  log.info('run start', { runId, mode: mode || 'chat', taskName: taskName || null, promptLen: (prompt || '').length })
  try {
    // The decision model drives the chat and the schedules (with no model linked it says so). Only on the main thread
    // (the agent's durable storage has one owner), and not for an agent's own step lists, which are walked locally.
    let ranAgent = false,
      modelFailed = false
    if (isMainThread && mode !== 'steps') {
      const agent = await import('../agent/engine-host.js')
      try {
        try {
          await agent.runAgent({ req, emit, ctrl, hostCall, onSubmission: req.onSubmission })
        } catch (e) {
          // the chat's saved agent state is unreadable (it was cut off while being written): start its agent afresh once, and say so
          if (!agent.isDamagedState(e) || ctrl?.stopped) throw e
          log.warn("agent state unreadable; starting the chat's agent afresh", {
            runId,
            error: String(e.message).slice(0, 160),
          })
          agent.forgetConversation(runId)
          const note = `notice-${Date.now()}`
          emit({
            kind: 'msg_start',
            runId,
            msg: {
              mid: note,
              role: 'assistant',
              text: '',
              time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
              streaming: true,
              toolRuns: [],
              senderId: 'assistant',
              senderName: 'Zod',
            },
          })
          emit({
            kind: 'token',
            runId,
            mid: note,
            text: "This chat's saved agent memory could not be read, so I started it afresh. Your messages above are still here, but I no longer remember them: say again what matters.",
          })
          emit({ kind: 'msg_end', runId, mid: note })
          await agent.runAgent({ req, emit, ctrl, hostCall, onSubmission: req.onSubmission })
        }
        ranAgent = true
        nameIt = !!prompt && !/^(cronrun|qrun)-/.test(String(runId))
      } catch (e) {
        if (!(e instanceof agent.AgentUnavailable)) throw e
        // A sub-agent is part of the parent's job: a local answer has no tools and no view of that task, so its
        // "answer" would be made up, and agent_spawn would hand the parent a confident nothing. The failure goes back
        // to the parent instead ("the sub-agent could not finish"), which can say so or do the part itself.
        if (/^sub-/.test(String(runId))) throw e
        log.warn('agent unavailable', { runId, reason: String(e.message).slice(0, 200) })
        // say so in the chat: why the model did not answer
        const mid = `notice-${Date.now()}`
        modelFailed = true
        // what went wrong, in a sentence a person can act on (not the provider's raw JSON): fallback.js classifies the failure
        const kind = classifyError(e.message).reason
        const said = /"message"\s*:\s*"([^"]{5,200})"/.exec(String(e.message)) // the provider's own words, when it gave some
        const free = /openrouter/i.test(req.settings?.llmBaseUrl || 'openrouter')
        const why =
          {
            rate_limit:
              "the provider's request limit is used up" +
              (free
                ? " (OpenRouter's free tier allows about 50 requests a day; adding credits raises it)"
                : ' (a daily or per-minute cap)'),
            overloaded: 'the provider is overloaded right now',
            auth: 'the provider refused the API key (check it in Settings > Model provider)',
            model_not_found:
              'the provider does not have the model "' +
              String(req.settings?.llmModel || '') +
              '" (pick another in the box under the message)',
            connection: `the provider could not be reached (is ${req.settings?.llmBaseUrl || 'its address'} up?)`,
            empty: 'the model returned an empty answer',
            context_overflow: 'this chat is longer than the model can read (start a new chat, or use Compact)',
          }[kind] ||
          String(e.message)
            .replace(/^model_error:\s*/i, '')
            .replace(/\{[\s\S]*$/, '')
            .trim()
            .slice(0, 160) ||
          'an unknown error'
        emit({
          kind: 'msg_start',
          runId,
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
        emit({
          kind: 'token',
          runId,
          mid,
          text:
            'The model did not answer: ' +
            why +
            (said && !why.includes(said[1]) ? `. The provider says: ${said[1]}` : '') +
            '. Send it again in a moment, or pick another model in the box under the message.',
        })
        emit({ kind: 'msg_end', runId, mid })
      }
    }
    // No model to answer with: say why and where to link one.
    if (!ranAgent && !modelFailed && mode !== 'steps') {
      const cfg = agentConfig(req.settings)
      const mid = `notice-${Date.now()}`
      emit({
        kind: 'msg_start',
        runId,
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
      emit({
        kind: 'token',
        runId,
        mid,
        text:
          'No model is linked' +
          (cfg.reason ? `: ${cfg.reason}` : '') +
          '. [Link one in Settings › Model provider](#zod-search=in%3Amodel) (a free OpenRouter key works, or any OpenAI-compatible address such as Ollama or LM Studio) and send this again.',
      })
      emit({ kind: 'msg_end', runId, mid })
    }
    log.info('run done', { runId })
    emit({ kind: 'done', runId })
    routinesAfterRun({
      runId,
      taskName,
      ok: !modelFailed,
      prompt,
      answer: answerText,
      toolCount,
      ms: Date.now() - startedAt,
    })
    // work the agent finished (it used tools, or took a while): a notification that opens this chat when pressed
    if (ranAgent && !modelFailed && nameIt && (toolCount > 0 || Date.now() - startedAt >= 8000)) {
      const clip = (t, n) =>
        String(t || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, n)
      try {
        addNotification({
          title: clip(prompt, 60) || 'Work finished',
          body: clip(answerText, 140),
          tone: 'success',
          sessionId: runId,
        })
      } catch {
        /* a notification that could not be written is not a failed run */
      }
    }
    // name the chat after what it is about, once the answer is saved (not blocking: it is already on screen)
    if (nameIt)
      import('../agent/title.js')
        .then((m) =>
          m.nameChat({
            runId,
            prompt,
            answer: answerText,
            settings: req.settings,
            authority: req.authority,
            rename: (id, title) =>
              rawEmit({ kind: 'ui_command', runId: null, action: 'rename_run', params: { runId: id, title } }),
          }),
        )
        .catch(() => {})
  } catch (e) {
    const msg = String(e?.message || e)
    log.error('run error', { runId, error: msg })
    const linked = (() => {
      try {
        return agentConfig(req.settings).ready
      } catch {
        return false
      }
    })()
    emit({
      kind: 'error',
      runId,
      text: msg,
      hint: linked
        ? 'Something failed inside the agent. Send the message again; if it keeps failing, start a new chat.'
        : 'No model is linked yet: add one in Settings > Model provider.',
    })
  }
}
