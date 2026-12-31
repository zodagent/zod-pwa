// Relays: what the daemon has (GET /api/relays), kept for the screen, and the things the person can do to one. The daemon is the source of truth: every action is
// sent to it and the list is read again. Nothing here is saved.
import { dirty, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { note } from './chatSay.js'
import { relaysOn } from './daemonNeeded.js'
import { CX } from './mainLayout.js'
import { plainResult, routinesFromRelays } from './relayWords.js'
import { G } from './shared.js'

/** list: the last answer of GET /api/relays; one: the opened relay with its source and runs; busy: ids being run or connected now. */
export const RL = { list: null, error: '', one: null, busy: new Set() }

const LOST = 'Zod could not reach the daemon.'
const ask = async (p) => {
  try {
    return (await p) || { ok: false, error: LOST }
  } catch {
    return { ok: false, error: LOST }
  }
}

/** Read the relays and apps again (and the opened relay), when the daemon has them. */
export async function readRelays() {
  if (!LIVE || !relaysOn()) return
  const j = await ask(LIVE.relays())
  if (j.ok === false || !Array.isArray(j.relays)) RL.error = j.error || LOST
  else {
    RL.error = ''
    RL.list = j
    st.routines = routinesFromRelays(j.relays)
    CX.servers = j.apps || []
  }
  if (st.relaySel) await readOne(st.relaySel)
  dirty()
}

async function readOne(id) {
  const j = await ask(LIVE.relay(id))
  if (st.relaySel !== id) return // another one was opened meanwhile
  RL.one = j.ok === false ? { id, error: j.error || LOST } : { id, source: j.source || '', runs: j.runs || [] }
  dirty()
}

let soon = 0
/** Something changed in the daemon: read again a moment later, once for a burst. */
export function readRelaysSoon() {
  if (soon || !relaysOn()) return
  soon = Number(
    setTimeout(() => {
      soon = 0
      void readRelays()
    }, 400),
  )
}

export function openRelay(id) {
  st.relayTab = 'relays'
  st.relaySel = id
  st.relayCode = false
  RL.one = null
  dirty()
  if (id) void readOne(id)
}

/** One thing done with the daemon while `key` shows as busy; what went wrong is said, and the list is read again. */
async function act(key, call, done) {
  if (RL.busy.has(key)) return
  RL.busy.add(key)
  dirty()
  const j = await ask(call())
  RL.busy.delete(key)
  if (j.ok === false) note('danger', j.error || 'That did not work.')
  else note('success', done(j))
  if (j.warning) note('warning', j.warning)
  await readRelays()
}

export function runRelay(r) {
  if (RL.busy.has(r.id)) return
  note('info', `Running “${r.title}”…`)
  return act(
    r.id,
    () => LIVE.relayOp({ op: 'run', id: r.id }),
    (j) => {
      const said = plainResult(j.result).slice(0, 200)
      return `“${r.title}” finished${said ? `: ${said}` : ''}`
    },
  )
}

export const setRelay = (r, on) =>
  act(
    `${r.id}:on`,
    () => LIVE.relayOp({ op: 'set', id: r.id, on }),
    () => `“${r.title}” is now ${on ? 'on' : 'off'}.`,
  )

export const removeRelay = (r) =>
  act(
    r.id,
    () => LIVE.relayOp({ op: 'remove', id: r.id }),
    () => {
      if (st.relaySel === r.id) openRelay(null)
      return `I deleted “${r.title}”. Its apps stay connected.`
    },
  )

/** connect | disconnect | remove, on one app. A connect that is still going is looked at again a few times (the daemon sends no event for it). */
export async function appOp(a, op) {
  await act(
    `app:${a.id}`,
    () => LIVE.relayAppOp(a.id, op),
    () =>
      op === 'connect'
        ? `I asked ${a.name} to connect.`
        : `${a.name} is ${op === 'remove' ? 'removed, with its keys' : 'disconnected'}.`,
  )
  for (let i = 0; op === 'connect' && i < 5; i++) {
    if (RL.list?.apps?.find((x) => x.id === a.id)?.status !== 'connecting') return
    await new Promise((r) => setTimeout(r, 2000))
    await readRelays()
  }
}

Object.assign(G, { readRelays, readRelaysSoon, openRelay })
