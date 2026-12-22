// ── compress: older turns become one summary entry ──────────────────────────────────────────────────────────────────
// The journal is never rewritten. A `compress` entry says "everything up to seq N is summarised as this"; messagesFromJournal (loop.js)
// shows the summary instead. The cut falls on a user message so a tool call is never separated from its result.
import { messagesFromJournal } from './loop.js'

export async function compressJournal({ journal, run, summarize, keepMessages = 6 }) {
  const entries = journal.read(run)
  const msgs = entries.filter((e) => e.kind === 'message')
  const visible = messagesFromJournal(entries)
  if (visible.length <= keepMessages + 2) return false
  let cut = -1
  for (let i = msgs.length - keepMessages; i > 0; i--)
    if (
      msgs[i].message.role === 'user' &&
      typeof msgs[i].message.content === 'string' &&
      !msgs[i].message.content.startsWith('[picture')
    ) {
      cut = i
      break
    }
  if (cut <= 0) return false
  const old = msgs.slice(0, cut)
  const transcript = messagesFromJournal([...entries.filter((e) => e.kind === 'compress'), ...old])
    .map((m) => `${m.role}: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`)
    .join('\n')
    .slice(-60000)
  const summary = String(await summarize(transcript)).trim()
  if (!summary) return false
  journal.append(run, { kind: 'compress', upto: old.at(-1).seq, summary })
  return true
}
