// ── What the browser tests use to put messages on the canvas: window.zod.sayUser, say, setBusy, sayPayload ───────────────────────────────

import { dirty, msgsOf, RUNNING, st } from './appState.js'
import { caretDraws } from './caret.js'
import { TR } from './drawPrimitives.js'
import { attachPayload, notePayload } from './payloads.js'
import { G, V } from './shared.js'

export const chatTestHooks = {
  // for tests: the background tasks the Context panel lists (what /api/terminal answers), and how many braille loaders were drawn
  setTerm: (t) => {
    G.CX.term = t
    dirty()
  },
  bgSpins: () => V.bgSpin || 0,
  resetBgSpins: () => {
    V.bgSpin = 0
  },
  // for tests: how many typing cursors the last frame drew (one reply, one cursor)
  caretDraws,
  // for tests: the control that shows "Copied" right now, or ''
  copiedNow: () => (st.copied && performance.now() - st.copied.t < 1800 ? st.copied.id : ''),
  // for tests: how many tool rows have "Show more" pressed
  moreOpen: () => Object.entries(st.toolOpen).filter(([k, v]) => k.endsWith('|all') && v).length,
  // for tests: the pressable places on the screen: id, layer, size
  regions: () =>
    (V.regions || []).map((r) => [
      r.id,
      r.lay || 0,
      Math.round(r.w),
      Math.round(r.h),
      !!r.fn,
      Math.round(r.x),
      Math.round(r.y),
    ]),
  // for tests: every piece of text of the last frame: its words, where it starts, how wide it is, and which way it reads
  textRows: () =>
    TR.map((r) => ({ s: r.s, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.m(r.s.length)), rtl: !!r.rtl })),
  // for tests: what the open chat holds, in short
  peek: () =>
    JSON.stringify(
      msgsOf(st.sel).map((m) => ({
        r: m.r,
        t: String(m.t || '').slice(0, 40),
        approval: m.approval?.state,
        tools: m.tools?.length,
        streaming: m.streaming,
      })),
    ),
  // for tests: a message from the person, as the canvas draws it
  sayUser: (t) => {
    msgsOf(st.sel).push({ r: 'u', t, ts: Date.now() })
    st.stick = true
    st.chatSc = Infinity
    dirty()
  },
  // for tests: the message box as it looks while the agent is working
  setBusy: (b) => {
    st.busy = !!b
    dirty()
  },
  // for tests: which chats the server says are being answered right now (the sidebar's Active section and the spinners)
  setRunning: (ids) => {
    RUNNING.clear()
    for (const id of ids || []) RUNNING.add(id)
    dirty()
  },
  runningIds: () => [...RUNNING],
  // for tests: open a folder as a project (its own vault), and feed the window what the server pushes when the agent changes that folder's settings
  openFolder: (folder) => G.projAddFolder(folder),
  folderPatch: (c) => G.projTakeFolder(c),
  leaveFolder: () => G.projUse(null),
  // a reply as the canvas draws it (for looking at markdown and for tests)
  // { stream: true } makes it a reply still arriving: typed out at an even pace with the cursor at its end, as a live run draws it
  say: (md, o = {}) => {
    msgsOf(st.sel).push({
      r: 'a',
      t: md,
      shown: o.stream ? 0 : md.length,
      ts: Date.now(),
      model: st.model,
      steps: [],
      ...(o.tools ? { tools: o.tools.map((t) => (typeof t === 'string' ? { name: t } : t)) } : {}), // a name, or a whole run ({ name, status, result, image })
      ...(o.stream ? { smooth: true, streaming: true } : {}),
    })
    st.stick = true
    st.chatSc = Infinity
    dirty()
  },
  // for tests: a reply that has a payload, as a finished run leaves one
  sayPayload: (md, payload) => {
    const mid = `t${Date.now()}`
    msgsOf(st.sel).push({ r: 'a', t: md, shown: md.length, ts: Date.now(), model: st.model, steps: [], mid })
    notePayload('t', payload)
    attachPayload('t', mid)
    dirty()
  },
}
