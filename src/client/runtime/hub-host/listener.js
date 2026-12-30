// Listen mode. The person tells an MCP client (Claude Code, say) to listen to Zod: it calls `zod_listen` in a loop, and while it does, the model part of the person's own chats is answered
// by it instead of by the model the person configured. Every chat run of the owner is the same decision harness as ever: the decision model picks each step; where the harness needs words
// (the reply, the arguments of a call, a consulted step, a plan, a summary) the run waits here, the next `zod_listen` returns the ask, and the client's answer goes back into the run.
// Chats, runs and settings stay in the daemon's folder and the window follows them live; nothing is kept by the client. When the client stops listening (no call for a minute, or `stop`),
// the owner's own configured model answers again, with no switch to flip.
//
// The client chooses nothing for the owner beyond words: the gate, the settings, Auto mode and the owner's approvals work as they always did.
import { createWriter } from './writer.js'

const ACTIVE_MS = 60000 // the client has asked again within this long
const ANSWER_MS = 3 * 60 * 1000 // how long a run waits for the listener's answer before it says the model did not answer
const WAIT_MS = 25000

/**
 * @param {{ getSettings: () => any, notify?: (text: string) => void, changed?: () => void, waitMs?: number, activeMs?: number, now?: () => number }} o
 */
export function createListener({
  getSettings,
  notify = () => {},
  changed = () => {},
  waitMs = WAIT_MS,
  activeMs = ACTIVE_MS,
  now = Date.now,
}) {
  let who = null // { session, client }
  let lastPoll = 0
  const queue = [] // asks out, oldest first
  const writers = new Map() // ask id -> writer
  let wake = null

  const outstanding = () => queue.some((a) => writers.get(a.id)?.pending()?.id === a.id)
  const active = () => getSettings().llmListener !== false && !!who && (now() - lastPoll < activeMs || outstanding())

  function say(text) {
    try {
      notify(text)
    } catch {}
  }

  /** The oldest ask that is still out (one whose run ended or gave up is dropped), or null. */
  function take() {
    for (let i = 0; i < queue.length; i++) {
      const a = queue[i]
      if (writers.get(a.id)?.pending()?.id === a.id) {
        queue.splice(i, 1)
        return a
      }
      queue.splice(i--, 1)
    }
    return null
  }

  function release(session, client) {
    if (who?.session === session) {
      who = null
      for (const w of new Set(writers.values()))
        w.cancel(`${client || 'the listening client'} stopped listening: send it again and your own model answers`) // a run waiting for its answer does not wait for ever
      say(`${client || 'The client'} stopped listening: your own model answers again.`)
      changed()
    }
    return { ok: true, state: 'stopped' }
  }

  /** A client starts (or goes on) listening; an error when the owner has switched it off. */
  function attach(session, client) {
    if (who?.session === session) return null
    if (getSettings().llmListener === false)
      return { ok: false, error: 'the person has switched listening off in Zod (Settings > Models)' }
    who = { session, client }
    say(`${client || 'A client'} is listening: it answers for your chats while it does.`)
    changed()
    return null
  }

  return {
    active,
    status: () => ({ active: active(), client: who?.client || '', session: who?.session || '' }),

    /** A writer for a chat run of the owner while a client is listening, else null (the run uses the configured model). */
    writerFor(runId) {
      if (!active()) return null
      const writer = createWriter({
        idPrefix: `${runId}:`,
        history: true,
        label: who?.client || 'listener', // shown as the model of the reply
        answerTimeoutMs: ANSWER_MS,
        onAsk: (a) => {
          writers.set(a.id, writer)
          queue.push({ ...a, run: runId })
          const w = wake
          wake = null
          w?.()
        },
      })
      return writer
    },

    /** One `zod_listen` call: take the answer (if any) into its run, then wait for the next ask. */
    async poll({ session, client = '', answer = null, stop = false }) {
      if (stop) return release(session, client)
      lastPoll = now() // (before the window is told: it is active from this call)
      const refused = attach(session, client)
      if (refused) return refused
      if (answer && typeof answer === 'object') {
        const w = writers.get(answer.id)
        if (!w?.answer(answer)) return { ok: false, error: 'that answer is not for an ask that is out (answer.id)' }
        writers.delete(answer.id)
      }
      let a = take()
      if (!a) {
        await new Promise((res) => {
          wake = res
          setTimeout(res, waitMs)
        })
        wake = null
        lastPoll = now()
        a = take()
      }
      return a
        ? { ok: true, state: 'ask', ask: a }
        : { ok: true, state: 'idle', note: 'Nothing asked yet: call zod_listen again.' }
    },
  }
}
