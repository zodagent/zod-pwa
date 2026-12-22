// ── The model client: one OpenAI-compatible chat call, streamed ─────────────────────────────────────────────────────
// For the decision model (T1) and for the specialist (T2). Any address that speaks /chat/completions works (OpenRouter, Ollama, LM Studio,
// a local llama.cpp server). It streams text and tool calls, reads usage, retries what is worth retrying, and fixes the two quirks servers
// have: a turn that made tool calls but says finish_reason "stop", and a stream that ends with [DONE] and no finish_reason.
const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

// Gemini 3.x's OpenAI-compatible endpoint attaches a thought signature to each tool call that must come back with the call in the next request.
// It is remembered by call id and put back; once any signature was seen, a call without one (from before) gets Google's documented skip value.
const signatures = new Map()
const SKIP_SIGNATURE = 'skip_thought_signature_validator'
const withSignatures = (messages) =>
  !signatures.size
    ? messages
    : messages.map((m) =>
        m.role === 'assistant' && m.tool_calls
          ? {
              ...m,
              tool_calls: m.tool_calls.map((tc) => ({
                ...tc,
                extra_content: { google: { thought_signature: signatures.get(tc.id) || SKIP_SIGNATURE } },
              })),
            }
          : m,
      )

const DAILY = /per-day|daily|free-models-per-day/i
const RETRY = /\b(429|500|502|503|504|529)\b|overloaded|rate.?limit|econnreset|etimedout|fetch failed|socket/i

/**
 * @param {{ baseUrl: string, apiKey?: string, model: string, messages: object[], tools?: object[], signal?: AbortSignal,
 *   onText?: (d: string) => void, onThinking?: (d: string) => void, fetchImpl?: typeof fetch, maxTokensField?: string,
 *   maxTokens?: number, retries?: number, baseDelayMs?: number, extraBody?: object }} o
 * @returns {Promise<{ text: string, toolCalls: { id: string, name: string, arguments: object, raw: string }[], usage: object, finish: string }>}
 */
export async function infer(o) {
  const retries = o.retries ?? 2
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(o)
    } catch (e) {
      // a daily limit is not lifted by waiting seconds: trying again only spends more of the day's requests
      if (
        o.signal?.aborted ||
        attempt >= retries ||
        DAILY.test(String(e?.message || e)) ||
        !RETRY.test(String(e?.message || e))
      )
        throw e
      await sleep((o.baseDelayMs ?? 1500) * 2 ** attempt, o.signal)
    }
  }
}

async function once(o) {
  const doFetch = o.fetchImpl || fetch
  const body = {
    model: o.model,
    messages: withSignatures(o.messages),
    stream: true,
    stream_options: { include_usage: true },
    ...(o.tools?.length ? { tools: o.tools.map(asTool) } : {}),
    ...(o.maxTokens ? { [o.maxTokensField || 'max_tokens']: o.maxTokens } : {}),
    ...(o.extraBody || {}),
  }
  const res = await doFetch(`${String(o.baseUrl).replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) },
    body: JSON.stringify(body),
    signal: o.signal,
  })
  if (!res.ok) throw new Error(`model_error: ${res.status} ${(await res.text().catch(() => '')).slice(0, 400)}`)
  let text = ''
  let finish = ''
  let usage = {}
  const calls = new Map() // index -> { id, name, raw }
  const handle = (chunk) => {
    if (chunk.usage) usage = chunk.usage
    const choice = chunk.choices?.[0]
    if (!choice) return
    const d = choice.delta || {}
    const think = d.reasoning_content ?? d.reasoning
    if (think) o.onThinking?.(String(think))
    if (d.content) {
      text += d.content
      o.onText?.(d.content)
    }
    for (const tc of d.tool_calls || []) {
      const slot = calls.get(tc.index ?? 0) || { id: '', name: '', raw: '' }
      if (tc.id) slot.id = tc.id
      const sig = tc.extra_content?.google?.thought_signature
      if (sig && slot.id) signatures.set(slot.id, sig)
      if (tc.function?.name) slot.name += tc.function.name
      if (tc.function?.arguments) slot.raw += tc.function.arguments
      calls.set(tc.index ?? 0, slot)
    }
    if (choice.finish_reason) finish = choice.finish_reason
  }
  const decoder = new TextDecoder()
  let rest = ''
  let done = false
  const feed = (line) => {
    const t = line.trim()
    if (!t.startsWith('data:')) return
    const data = t.slice(5).trim()
    if (data === '[DONE]') return void (done = true)
    try {
      handle(JSON.parse(data))
    } catch {
      /* a partial or non-JSON line: skipped */
    }
  }
  const reader = res.body.getReader()
  for (;;) {
    const { value, done: end } = await reader.read()
    if (end) break
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n')
    rest = lines.pop()
    for (const l of lines) feed(l)
  }
  if (rest) feed(rest)
  if (o.signal?.aborted) throw new Error('stopped')
  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, c], i) => ({
      id: c.id || `call_${i}_${Date.now().toString(36)}`,
      name: c.name,
      raw: c.raw,
      arguments: parseArgs(c.raw),
    }))
  if (toolCalls.length && (!finish || finish === 'stop')) finish = 'tool_calls'
  if (!finish && done) finish = 'stop'
  return { text, toolCalls, usage: normalizeUsage(usage), finish }
}

const parseArgs = (raw) => {
  if (!raw?.trim()) return {}
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return { __unparsed: raw.slice(0, 2000) }
  }
}

const normalizeUsage = (u) => ({
  input: u.prompt_tokens || 0,
  output: u.completion_tokens || 0,
  cacheRead: u.prompt_tokens_details?.cached_tokens || 0,
  cacheWrite: 0,
})

const asTool = (t) => ({
  type: 'function',
  function: {
    name: t.name,
    description: t.description || '',
    parameters: t.parameters || { type: 'object', properties: {} },
  },
})
