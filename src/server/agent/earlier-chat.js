// A chat that is a file but has no agent conversation yet (it came with a folder, or the agent's storage was started fresh) would
// start the model blind. Its earlier turns are read from the chat file and given with the first new message, so it carries on from them.
import { getRun } from '../chat/chat-files.js'

const PER_MESSAGE = 1500
const TOTAL = 12000

/** The earlier turns of chat `runId` as one text for the model, or '' when there are none. `prompt` is the new message (already saved as the last turn). */
export function earlierChat(runId, prompt = '') {
  const messages = (getRun(runId)?.messages || []).filter(
    // a notice is the app talking ("No model is linked"), not something the person or the model said: the model must never read it as its own words
    (m) => (m.role === 'user' || m.role === 'assistant') && m.text && !String(m.mid || '').startsWith('notice-'),
  )
  const last = messages[messages.length - 1]
  if (last?.role === 'user' && String(last.text).trim() === String(prompt).trim()) messages.pop()
  const lines = []
  let size = 0
  for (const m of messages.reverse()) {
    const line = `${m.role === 'user' ? 'Person' : 'You'}: ${String(m.text).slice(0, PER_MESSAGE)}`
    if (size + line.length > TOTAL) break
    lines.unshift(line)
    size += line.length
  }
  return lines.length
    ? `[The earlier part of this chat, from its saved file:]\n${lines.join('\n\n')}\n[End of the earlier part.]\n\n`
    : ''
}
