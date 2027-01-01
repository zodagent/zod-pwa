// The context window of a long chat: when what is about to be sent is more than about 70% of the model's window, everything but the last few messages is
// summarised by the chat model into one note that goes first (the decision model asks "window_full" about the same numbers in the old engine; here the
// numbers decide). The tool-call/result pairs in the kept tail stay whole, so a provider never sees a result without its call.
const DEFAULT_WINDOW = 128000
const KEEP = 6
const KEEP_TAIL = 4 // the latest messages are always sent as they are
const MAX_ITEMS = 40 // exchanges put to the decision model at once; older ones are set aside without asking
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

/** An estimate of what one request carries, in tokens: the messages and the tool definitions together. Matches the panel's 0.27 tokens per character. */
export const estimateTokens = (messages = [], tools = []) =>
  Math.max(
    1,
    Math.round(
      (messages.reduce(
        (n, m) =>
          n +
          String(typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? m.text ?? '')).length +
          JSON.stringify(m.tool_calls || '').length,
        0,
      ) +
        JSON.stringify(tools || []).length) *
        0.27,
    ),
  )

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

/** The chat as exchanges: a request of the person with what followed it. */
function exchanges(msgs) {
  const out = []
  for (const m of msgs) {
    const text = typeof m.content === 'string' ? m.content : ''
    if (m.role === 'user' || !out.length)
      out.push({ msgs: [m], person: m.role === 'user' ? text : '', zod: m.role === 'user' ? '' : text })
    else {
      out.at(-1).msgs.push(m)
      out.at(-1).zod ||= text
    }
  }
  return out
}

/**
 * The decision model chooses what the chat model needs to be given: each earlier exchange is judged against the latest request, and those it does not need are
 * set aside (one line says how many, with their first words). Messages are untouched when the chat is short, the model cannot be asked, or nothing is set aside.
 * @param {{ messages: any[], objective: string, window?: number, relevance: (objective: string, items: { person: string, zod: string }[]) => Promise<(number | null)[] | null> }} o
 * @returns {Promise<{ messages: any[], dropped: number, asked?: number, probs?: (number | null)[] }>}
 */
export async function selectContext({ messages, objective, window = DEFAULT_WINDOW, relevance }) {
  if (messages.length < KEEP_TAIL + 5 || tokensOf(messages) < window * 0.02) return { messages, dropped: 0 }
  const tail = messages.slice(-KEEP_TAIL)
  const older = exchanges(messages.slice(1, -KEEP_TAIL))
  const recent = older.slice(-MAX_ITEMS)
  const ancient = older.slice(0, -MAX_ITEMS)
  const probs = await relevance(objective, recent)
  if (!probs) return { messages, dropped: 0 }
  const seen = { asked: recent.length, probs }
  const kept = []
  const dropped = [...ancient]
  for (const [i, e] of recent.entries()) {
    if (probs[i] === null || probs[i] >= 0.4)
      kept.push(e) // not answered: kept
    else dropped.push(e)
  }
  if (!dropped.length) return { messages, dropped: 0, ...seen }
  const gists = dropped
    .slice(-6)
    .map((e) => `"${(e.person || e.zod).replace(/\s+/g, ' ').slice(0, 50)}"`)
    .join(', ')
  const note = {
    role: 'user',
    content: `[${dropped.length} earlier exchange${dropped.length === 1 ? '' : 's'} not needed for this request were set aside: ${gists}. Ask if you need them.]`,
  }
  return { messages: [messages[0], note, ...kept.flatMap((e) => e.msgs), ...tail], dropped: dropped.length, ...seen }
}
