// The small dot at the right of a chat in the sidebar: what the chat is doing or wants from you, in one colour.
// Waiting for you (an approval) amber, working blue (it breathes), a problem red, something to look at orange, finished and unseen green.
const COLORS = { wait: '#e8b84a', work: '#4a9eff', bad: '#e5534b', warn: '#e08a3c', done: '#4ec27a' }

/** The state of one chat, from the notifications and the set of running chats (handed in, so this stays pure): 'wait' | 'work' | 'bad' | 'warn' | 'done' | '' (nothing to say). */
export function chatState(id, allNotes, running) {
  const notes = (allNotes || []).filter((n) => n.session === id)
  if (notes.some((n) => n.approval)) return 'wait'
  if (running.has(id)) return 'work'
  const fresh = notes.filter((n) => n.unread)
  if (fresh.some((n) => n.level === 'bad')) return 'bad'
  if (fresh.some((n) => n.level === 'warn')) return 'warn'
  return fresh.length ? 'done' : ''
}

/** [colour, opacity] of the dot for a state; the working one breathes. */
export function dotLook(state) {
  const pulse = state === 'work' ? 0.65 + 0.35 * Math.sin(performance.now() / 300) : 1
  return [COLORS[state], pulse]
}
