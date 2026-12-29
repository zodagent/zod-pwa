// What Zod says in the chat about what just happened: a success, a problem, or something to know (and where it goes when no chat is open).

import { conv, dirty, msgsOf, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { G, V } from './shared.js'
import { wall } from './wallpaper.js'

/** What each kind of notice sounds like when Zod says it: a lead, and what can be done next. */
const NOTICE = {
  success: [null, null],
  danger: [null, ['Why did that fail?', 'Try again']],
  warning: [null, ['What does that mean?']],
  info: [null, null],
}

const TONE = { danger: 'error', warning: 'warning', success: 'success', info: 'info' }
/** What was done is also a notification: a result or a problem stays in the bell, an acknowledgement ("done", "now doing this…") goes by itself in a minute. False when there is no server to keep it. */
function notify(msg, kind) {
  if (!LIVE?.noteOp) return false
  const title = String(msg || '')
    .trim()
    .slice(0, 160)
  const ephemeral = title.endsWith('…') // only "now doing this…" goes by itself; what was done stays in the bell
  if (title) LIVE.noteOp('add', { item: { title, tone: TONE[kind] || 'info', ephemeral } }).catch(() => {})
  return true
}

/** The chat that collects what happens while no chat is open (a notice has to land somewhere you can read it). */
function activityChat() {
  let c = V.convs.find((x) => x.panelKind === 'activity')
  if (!c) {
    c = { id: `activity${Date.now().toString(36)}`, title: 'Activity', g: 1, panelKind: 'activity' }
    V.convs.unshift(c)
  }
  return c
}

/** The steps of what Zod is doing, kept for the block that draws them: { steps: [{ text, kind, run }], img } (a step is shown as running until the next one). */
export const ACTS = new Map()
let actSeq = 0

const sentence = (t) =>
  String(t)
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/(\.{2,}|…)?\.?$/, (m) => (/\.{2,}|…/.test(m) ? '…' : '.'))

/** Zod reports what happens as an agent would: one running account of the work, a step for each thing done, in the chat that is open (or in
 *  Activity when none is). Steps that follow one another join one message; a step ending in "…" is running until the next one comes.
 *  Returns 'chat' when it was said where the person is looking. */
export function say(text0, _key, scroll = true, kind = 'info', chips = null) {
  notify(text0, kind) // what was done is a notification (the bell) AND a line in the chat the person is in: never a banner over the screen. `chips`: buttons under the line (Undo)
  const here = st.view === 'chat' && conv(st.sel),
    id = here ? st.sel : activityChat().id,
    msgs = msgsOf(id),
    last = msgs.at(-1),
    now = Date.now(),
    text = sentence(text0),
    // the picture being set, when the words are about the wallpaper
    img = /wallpaper/i.test(text) ? wall.setting?.url || wall.url || null : null,
    step = { text, kind, run: kind === 'info' && text.endsWith('…'), img },
    follow = chips || NOTICE[kind]?.[1] || null
  let act = last?.act && now - last.actAt < 120000 ? ACTS.get(last.act) : null
  // a new piece of work (it starts running) after the last one finished is a card of its own, with its own picture
  if (act && step.run && !act.steps.some((o) => o.run)) act = null
  if (act) {
    for (const o of act.steps) {
      if (!o.run) continue
      o.run = false
      o.kind = kind === 'danger' ? 'danger' : 'success'
    }
    if (act.steps.at(-1)?.text !== text) act.steps.push(step)
    else act.steps[act.steps.length - 1] = step
    last.actAt = now
    if (follow) last.follow = follow
  } else {
    const aid = ++actSeq
    act = { steps: [step] }
    ACTS.set(aid, act)
    msgs.push({
      r: 'a',
      t: `\`\`\`zod-steps\n${JSON.stringify({ id: aid })}\n\`\`\``,
      thinking: false,
      ts: now,
      model: st.model,
      local: true,
      act: aid,
      actAt: now,
      follow,
    })
  }
  if (img) act.img = img
  if (here) {
    st.stick = scroll // a step under a control leaves the view where it is, so the control stays under the pointer
    if (scroll) st.chatSc = Infinity
  }
  dirty()
  return here ? 'chat' : 'activity'
}
G.say = say

/** The notices an act card holds, as plain lines. */
export const actSteps = (aid) => ACTS.get(aid)?.steps.map((s) => s.text)

/** Zod reports what it just did: a success, a problem, or something to know. */
export const note = (kind, text) => say(text, `${kind}:${text}`, true, kind)

/** The chats that live only in this window (each panel's own chat, Activity, a new chat nothing was sent to yet), with their messages: kept when the server's chats are read again. */
G.localChats = (known = []) =>
  V.convs
    .filter((c) => c.panelKind || (c.fresh && !known.some((k) => k.id === c.id)))
    .map((c) => [c, st.msgs[c.id] || []])
G.restoreChats = (list) => {
  for (const [c, m] of list) {
    if (!V.convs.some((x) => x.id === c.id)) V.convs.unshift(c)
    st.msgs[c.id] = m
  }
}

/** The person pressed a suggested answer that Zod handles itself: it shows as their message, then it runs. */
G.answer = (chip) => {
  const msgs = msgsOf(st.sel)
  // the screen this answer opens is already the last message: show it, do not stack a second one
  if (chip.key && msgs.at(-1)?.panelKey === chip.key) {
    st.stick = true
    st.chatSc = Infinity
    dirty()
    return
  }
  msgs.push({ r: 'u', t: chip.label, ts: Date.now(), local: true })
  chip.run()
  st.stick = true
  st.chatSc = Infinity
  dirty()
}

export const clip = (t, n) => {
  const s = String(t || '').replace(/\s+/g, ' ')
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

/** Put the first words of a request in the message box, ready to finish. */
export function start(words, tell) {
  st.input = words
  st.kb = 'input'
  st.caret = true
  G.focusSink?.()
  note('info', tell)
}
