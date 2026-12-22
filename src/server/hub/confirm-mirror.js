// An Allow / Deny question from a sub-agent is shown in the sub-agent's own chat AND in the chat that started it, so the person who is
// watching the parent can answer it there (the answer is the same one: one id, settled once) instead of finding a chat waiting out its timer.

import { getRun } from '../chat/chat-files.js'
import { notificationsOp, readNotifications } from '../core/notifications.js'

/** Send a confirm / confirm_resolved event for `runId`, and for its parent chat when `runId` is a sub-agent's. */
export function announceConfirm(broadcast, runId, event) {
  inBell(runId, event)
  broadcast({ type: 'chat', runId: null, event: { ...event, runId } })
  // up the chain: a sub-agent's question is also shown in the chat that started it, and in that one's parent when it is a sub-agent too
  // (a sub-agent can start sub-agents), so it reaches the chat the person is watching; each copy is labelled with the sub-agent that asked
  const asker = getRun(runId)
  const text = event.text && asker?.title ? `[${asker.title}] ${event.text}` : undefined
  let id = runId
  for (let hops = 0; hops < 4 && String(id || '').startsWith('sub-'); hops++) {
    const parent = getRun(id)?.subagentOf
    if (!parent) return
    broadcast({ type: 'chat', runId: null, event: { ...event, runId: parent, ...(text ? { text } : {}) } })
    id = parent
  }
}

// The same question is in the notifications, so it can be answered from the bell (one row each, "Allow all" for several): it is there while
// it waits and gone when it is answered, timed out or stopped.
// what is asked, in one line: a card's first line is often only "Run a script that will do 1 thing:", so its first item is the headline
function headline(text) {
  const lines = String(text || 'Needs your OK')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const item = lines.length > 1 && /[:：]$/.test(lines[0]) ? lines.slice(1).find((l) => !/^allow it\??$/i.test(l)) : ''
  return String(item || lines[0])
    .replace(/^\d+\.\s*/, '')
    .replace(/^Run on this computer:\s*/i, '')
    .slice(0, 160)
}

function inBell(runId, event) {
  try {
    if (event.kind === 'confirm') {
      const title = headline(event.text)
      notificationsOp({
        op: 'add',
        item: {
          id: `ask-${event.id}`,
          kind: 'approval',
          tone: 'warn',
          title,
          body: String(event.text || ''),
          runId,
          sessionId: runId,
          approvalId: event.id,
        },
      })
    } else if (event.kind === 'confirm_resolved') {
      // the question leaves the bell and what was decided takes its place, so the person can see what was allowed or refused
      const asked = readNotifications().find((n) => n.id === `ask-${event.id}`)
      notificationsOp({ op: 'dismiss', id: `ask-${event.id}` })
      const said = event.why ? 'Timed out' : event.choice ? `Chose ${event.choice}` : event.ok ? 'Allowed' : 'Denied'
      if (asked)
        notificationsOp({
          op: 'add',
          item: {
            kind: 'toast',
            tone: event.ok ? '' : 'warn',
            title: `${said}: ${asked.title}`,
            runId,
            sessionId: runId,
          },
        })
    }
  } catch {
    /* the bell is a convenience: the card in the chat still works */
  }
}
