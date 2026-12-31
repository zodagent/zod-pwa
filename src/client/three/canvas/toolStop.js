// The stop button of one step: it ends that tool (or the background process it started) and nothing else; the reply goes on. The composer's button still stops the whole reply.

import { dirty, H_, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { hit, icon } from './hitRegions.js'
import { G } from './shared.js'
import { processOf } from './stepStopped.js'

const LOOK_MS = 3000 // how often the background processes are looked at while a row shows one

let looked = 0
let looking = false
/** Asks which background processes are running, at most every LOOK_MS; goes on by itself while one is, so its button goes away when it ends. */
async function look() {
  if (looking || !LIVE || !G.CX || Date.now() - looked < LOOK_MS) return
  looking = true
  try {
    const t = await LIVE.terminal()
    if (JSON.stringify(t) !== JSON.stringify(G.CX.term)) {
      G.CX.term = t
      dirty()
    }
  } catch {
    /* the last list stays */
  }
  looked = Date.now()
  looking = false
  if (G.CX.term?.processes?.some((p) => p.running)) setTimeout(dirty, LOOK_MS + 50) // the next frame that draws such a row looks again
}

/** What a row's button would stop: [{ r, proc }], a running call or the background process one left. */
export function stoppable(calls, running) {
  if (!LIVE) return []
  const out = []
  for (const r of calls) {
    if (r.name === 'shell_start') void look()
    const proc = processOf(r, G.CX?.term?.processes)
    if (proc) out.push({ r, proc })
    else if (r.id && r.name !== 'decision' && running(r)) out.push({ r, proc: '' })
  }
  return out
}

async function stopOne(chat, { r, proc }) {
  if (r.stopping) return
  r.stopping = true
  dirty()
  let said = ''
  try {
    const a = proc ? await LIVE.terminalStop(proc) : await LIVE.stopStep(chat, r.id)
    if (a?.ok && proc) {
      const p = G.CX.term?.processes?.find((x) => x.id === proc)
      if (p) p.running = false
    } else if (!a?.ok)
      said = proc
        ? 'I could not stop that process.'
        : a?.error === 'not found'
          ? 'Your daemon cannot stop a single step yet: update it. The button in the message box stops the whole reply.'
          : 'I could not stop that step.'
  } catch {
    said = 'The daemon did not answer, so that was not stopped.'
  }
  if (said || proc) r.stopping = false // a stopped call keeps its dim button until its end arrives
  if (said) toast(said, null, 'danger')
  dirty()
}

/** The button, its middle at (x, y): the composer's own stop sign, smaller. */
export function stopButton(list, x, y, id) {
  const wait = list.every((s) => s.r.stopping),
    chat = st.sel
  icon('stop', x, y, 13, wait ? '#77756f' : H_(id) ? '#ffffff' : '#e8b84a', 1.5, true)
  if (wait) return
  hit(x - 13, y - 13, 26, 26, id, () => list.forEach((s) => void stopOne(chat, s)), {
    tip: list.length > 1 ? `Stop these ${list.length}` : list[0].proc ? 'Stop this process' : 'Stop this step',
  })
}
