// The blocks a chat is drawn from: its messages, windowed so a long chat stays quick.
import { conv, dirty, msgsOf, RUNNING, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { DATA } from './hitRegions.js'
import { seedBlocks } from './markdownParser.js'
import { queueDrop, queueOf } from './queue.js'

/** The × on a waiting message: take it out of this chat's queue. */
export function dropWaiting(msg) {
  queueDrop(st, msg)
  dirty()
}

export function chatBlocks() {
  const c = conv(st.sel),
    msgs = msgsOf(st.sel),
    out = (DATA.chat[st.sel] || (c && !c.fresh && !LIVE ? seedBlocks(c) : [])).slice()
  // a question waiting in the bell for this chat shows as its card too (a window opened after the question was asked, or one that missed it)
  const last = msgs.at(-1),
    ask = (st.notes || []).find((n) => n.approval && n.session === st.sel)
  if (last && last.r === 'a') {
    if (ask && !last.approval)
      last.approval = { id: ask.approval, text: ask.sub || ask.title, state: 'pending', choices: null }
    else if (!ask && last.approval?.state === 'pending' && !RUNNING.has(st.sel)) last.approval.state = 'expired'
  }
  // a long chat draws only its latest messages (every message is laid out and drawn on each frame, so the cost grew with the chat): the rest
  // is one line, "Show earlier messages", that brings 40 more at a time
  st.chatShow ||= {}
  const keep = st.chatShow[st.sel] || 40,
    from = Math.max(0, msgs.length - keep)
  if (from > 0) out.push({ t: 'earlier', n: from })
  else if (msgs.length) out.push({ t: 'divider', label: 'Today' })
  msgs.forEach((m, i) => {
    if (i < from) return
    out.push(
      m.r === 'u'
        ? { t: 'user', text: m.t, files: m.files, refs: m.fileRefs, ts: m.ts, idx: i }
        : { t: 'assistant', m, idx: i, ts: m.ts, last: i === msgs.length - 1 },
    )
  })
  // messages sent while a reply is running wait in this chat's queue: they show at the end, marked Waiting, until their turn
  for (const q of queueOf(st))
    out.push({ t: 'user', text: q.t, files: q.att?.map((a) => a.name || a), refs: q.att, waiting: q })
  return out
}
