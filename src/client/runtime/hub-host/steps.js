// The step API: a third party (an MCP client such as Claude Code) uses the hub's loop without giving it a model. `start` begins a run with the caller's task; the run goes on by
// itself, the decision models choosing every step that needs no words, and whenever words are needed it stops and says what it needs (an "ask"). The caller answers the ask with
// `next`, which returns the run's next ask or its end. See writer.js for what an ask holds and HUB_HOST_CONTRACT.md 3 for why.
//
// Who the caller is travels with every call ({ session, client }): a run belongs to the session that started it, and no other session can read, answer or stop it. A caller never
// reaches the owner's routes (index.js refuses it): not settings, not chats, not the library, not Auto mode. The approval of a gated call is the owner's, in a window; with no window
// open the call is refused, not left waiting (the caller's own answer is never an approval).
import { createWriter } from './writer.js'

const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
const RUNS_MAX = 24 // runs kept (finished ones too, a while)
const PER_SESSION = 3 // runs going at once for one session
const KEEP_MS = 30 * 60 * 1000
const WAIT_MS = 20000 // a `next` that has nothing yet answers "running" after this, and the caller asks again

const RUNNING_NOTE = 'Still working: call zod_next { run } again.'

/**
 * @param {{ hub: any, windowOpen?: () => boolean, waitMs?: number, now?: () => number }} o
 * `hub` is a createBrowserHub; `windowOpen` says whether the owner has a window to approve in.
 */
export function createSteps({ hub, windowOpen = () => false, waitMs = WAIT_MS, now = Date.now }) {
  const runs = new Map() // run id -> state
  let n = 0

  const wake = (r) => {
    const w = r.wake
    r.wake = null
    w?.()
  }

  /** What the hub says about a run: its words, its steps, an approval it is waiting for, its end. */
  function onEvent(r, e) {
    switch (e.kind) {
      case 'token':
        r.text += e.text || ''
        break
      case 'tool_start':
        if (e.run?.name !== 'decision') r.rows.set(e.run.id, { name: e.run.name, status: 'running' })
        break
      case 'tool_end': {
        const row = r.rows.get(e.rid)
        if (row) Object.assign(row, { status: e.patch?.status, result: clip(e.patch?.result || '', 160) })
        break
      }
      case 'confirm':
        askOwner(r, e)
        break
      case 'confirm_resolved':
        r.waiting = ''
        break
      case 'error':
        r.error = String(e.text || 'the run failed')
        wake(r)
        break
      case 'done':
        r.done = true
        wake(r)
        break
      default:
    }
  }

  /** A gated call: the owner's window decides; with none open the call is refused (the caller's own answer is never an approval). */
  function askOwner(r, e) {
    if (windowOpen()) {
      r.waiting = clip(e.text || 'an approval', 200)
      return
    }
    r.refused.push(clip(e.text || '', 200))
    // the owner is told, in the app's notifications and (through the daemon) on the desktop, so a refusal is not silent
    void hub.notes
      .add({
        id: `refused-${e.id}`,
        kind: 'approval',
        tone: 'warn',
        title: `${r.client || 'A client'} was refused`,
        body: `${clip(e.text || '', 200)} (open Zod to allow such things)`,
        runId: r.id,
      })
      .catch(() => {})
    queueMicrotask(() => hub.runner.answer(e.id, false)) // the hub registers the ask just after it announces it
  }

  hub.sockets.add({
    deliver(text) {
      let m
      try {
        m = JSON.parse(text)
      } catch {
        return
      }
      const r = runs.get(m.runId)
      if (r && m.type === 'chat') onEvent(r, m.event || {})
    },
  })

  function sweep() {
    const t = now()
    for (const [id, r] of runs) if (r.done && t - r.endedAt > KEEP_MS) runs.delete(id)
    while (runs.size > RUNS_MAX) {
      const old = [...runs.values()].find((r) => r.done) // the oldest finished one
      if (!old) break
      runs.delete(old.id)
    }
  }

  /** The caller's run, or why it is not. */
  const mine = (session, id) => {
    const r = runs.get(String(id || ''))
    return r && r.session === session ? r : null
  }

  /** What the caller is told now: its next ask, the end, or "still running" after a wait. */
  async function report(r) {
    if (!r.done && !r.error && !r.writer.pending()) {
      await new Promise((res) => {
        r.wake = res
        setTimeout(res, waitMs)
      })
    }
    r.wake = null
    if (r.done) r.endedAt ||= now()
    const base = { run: r.id }
    const a = r.writer.pending()
    if (a && !r.done) return { ...base, state: 'ask', ask: a }
    if (r.error) return { ...base, state: 'error', error: r.error, did: didOf(r) }
    if (r.done) {
      return {
        ...base,
        state: 'done',
        reply: r.text.trim(),
        did: didOf(r),
        ...(r.refused.length ? { refused: r.refused } : {}),
      }
    }
    return {
      ...base,
      state: 'running',
      ...(r.waiting ? { waitingFor: `the person's approval: ${r.waiting}` } : {}),
      note: RUNNING_NOTE,
    }
  }
  const didOf = (r) => [...r.rows.values()].slice(-12)

  async function start({ session, client = '', task, tools = [] }) {
    sweep()
    const text = String(task || '').trim()
    if (!text) return { ok: false, error: 'say what to do: task' }
    const live = [...runs.values()].filter((r) => r.session === session && !r.done)
    if (live.length >= PER_SESSION)
      return { ok: false, error: `this session already has ${live.length} runs going: finish or stop one` }
    if (runs.size >= RUNS_MAX && ![...runs.values()].some((r) => r.done))
      return { ok: false, error: 'too many runs going' }
    const owned = (Array.isArray(tools) ? tools : [])
      .filter((t) => t && /^[A-Za-z][\w.-]{0,63}$/.test(String(t.name || '')))
      .slice(0, 40)
    const r = {
      id: `agent-${++n}${Math.random().toString(36).slice(2, 7)}`,
      session,
      client,
      text: '',
      rows: new Map(),
      errors: [],
      refused: [],
      waiting: '',
      done: false,
      error: '',
      wake: null,
      endedAt: 0,
    }
    r.writer = createWriter({ owned, onAsk: () => wake(r) })
    runs.set(r.id, r)
    await hub.refresh()
    const go = hub.runner.start(r.id, text, { caller: { kind: 'mcp', session, client }, writer: r.writer })
    if (!go.ok) {
      runs.delete(r.id)
      return { ok: false, error: go.error }
    }
    return { ok: true, ...(await report(r)) }
  }

  async function next({ session, run, answer }) {
    const r = mine(session, run)
    if (!r) return { ok: false, error: 'no such run in this session' }
    if (answer && typeof answer === 'object') {
      const pending = r.writer.pending()
      if (!pending || pending.id !== answer.id)
        return { ok: false, error: 'that answer is not for the ask that is out (answer.id)' }
      r.writer.answer(answer)
    }
    return { ok: true, ...(await report(r)) }
  }

  function stop({ session, run }) {
    const r = mine(session, run)
    if (!r) return { ok: false, error: 'no such run in this session' }
    hub.runner.stop(r.id)
    r.writer.cancel()
    return { ok: true, stopped: !r.done }
  }

  return { start, next, stop, runs }
}
