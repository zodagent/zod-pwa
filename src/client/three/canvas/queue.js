// The queue of waiting messages, kept per chat: a message you send while a reply is running belongs to the chat you sent it in, and only
// that chat's panel shows it. (It used to be one list for the whole window, so a message queued in one chat appeared in every chat's panel
// and could be sent into whichever chat happened to finish first.)
// Pure: the state object is handed in, so this file needs no browser to be tested.

/** The waiting messages of a chat (the one open now by default). */
export const queueOf = (s, id = s.sel) => s.queues?.[id] || []
/** Queue a message for a chat. Returns the list it went into. */
export function queuePush(s, msg, id = s.sel) {
  if (!s.queues) s.queues = {}
  const q = (s.queues[id] = s.queues[id] || [])
  q.push(msg)
  return q
}
/** The next waiting message of that chat, removed from its queue, or null. */
export function queueShift(s, id = s.sel) {
  const q = queueOf(s, id)
  const nx = q.length ? q.shift() : null
  if (q.length === 0 && s.queues) delete s.queues[id]
  return nx
}
/** Drop one waiting message (the same object) from a chat's queue. */
export function queueDrop(s, msg, id = s.sel) {
  if (!s.queues) return
  const q = s.queues[id]
  if (!q) return
  const i = q.indexOf(msg)
  if (i >= 0) q.splice(i, 1)
  if (q.length === 0) delete s.queues[id]
}
/** Empty one chat's queue. */
export function queueClear(s, id = s.sel) {
  if (s.queues) delete s.queues[id]
  if (s.queue) s.queue = [] // an older window may still hold the single list
}
