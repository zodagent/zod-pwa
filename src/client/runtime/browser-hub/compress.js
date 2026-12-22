// The context window of a long chat: when what is about to be sent is more than about 70% of the model's window, everything but the last few messages is
// summarised by the chat model into one note that goes first (the decision model asks "window_full" about the same numbers in the old engine; here the
// numbers decide). The tool-call/result pairs in the kept tail stay whole, so a provider never sees a result without its call.
export const DEFAULT_WINDOW = 128000
const KEEP = 6
const tokensOf = (messages) =>
  Math.ceil(
    messages.reduce(
      (n, m) =>
        n +
        String(typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '')).length +
        JSON.stringify(m.tool_calls || '').length,
      0,
    ) / 4,
  )
export const estimateTokens = tokensOf

/** Where the tail begins: at least KEEP messages from the end, moved back to a message that is not a tool result. */
function tailStart(messages) {
  let i = Math.max(1, messages.length - KEEP)
  while (i > 1 && messages[i].role === 'tool') i--
  return i
}

/**
 * @param {{ messages: any[], window?: number, summarize: (text: string) => Promise<string> }} o
 * @returns the messages, shortened when they were too long (the same array when not); messages[0] is the system message
 */
export async function compressMessages({ messages, window = DEFAULT_WINDOW, summarize }) {
  if (tokensOf(messages) < window * 0.7 || messages.length <= KEEP + 2) return messages
  const cut = tailStart(messages)
  const old = messages.slice(1, cut)
  if (!old.length) return messages
  const transcript = old
    .map(
      (m) =>
        `${m.role}: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.tool_calls || m.content || '')}`,
    )
    .join('\n')
    .slice(0, 60000)
  let summary = ''
  try {
    summary = String(await summarize(transcript)).trim()
  } catch {
    summary = ''
  }
  if (!summary) return messages // could not summarise: send it as it is rather than lose it
  return [
    messages[0],
    { role: 'user', content: `[Earlier in this chat, summarised]\n${summary}` },
    ...messages.slice(cut),
  ]
}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.)/
const sizes = new Map() // address -> { at, byModel }

/** The model's context window in tokens: what the provider's list says (OpenRouter does), else a cautious number for a local server, else the default. */
export async function windowFor({ base, model }, fetchImpl) {
  try {
    let hit = sizes.get(base)
    if (!hit || Date.now() - hit.at > 3600000) {
      const r = await fetchImpl(`${base}/models`)
      const list = r.ok ? (await r.json()).data || [] : []
      hit = { at: Date.now(), byModel: new Map(list.map((m) => [m.id, Number(m.context_length) || 0])) }
      sizes.set(base, hit)
    }
    const n = hit.byModel.get(model)
    if (n > 0) return n
  } catch {}
  return LOCAL.test(base) ? 8000 : DEFAULT_WINDOW
}
