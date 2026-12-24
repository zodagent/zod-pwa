// Reading a streamed chat completion (server-sent events), and saying why a model did not answer in the person's words.

/** What the person is told when the model did not answer (the server's wording). */
export function whyFailed(e, base) {
  const m = String(e?.message || e || '')
  if (e?.name === 'AbortError') return 'it was stopped'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m))
    return `the provider could not be reached from this browser (is ${base || 'its address'} up, and does it allow requests from web pages?)`
  const status = m.match(/^HTTP (\d{3})/)
  if (status?.[1] === '401' || status?.[1] === '403') return 'the provider refused the key'
  if (status?.[1] === '404') return 'the provider does not know that model or address'
  if (status?.[1] === '429') {
    const why = m.replace(/^HTTP 429:?\s*/, '').slice(0, 140)
    return `the provider is rate limited${why ? ` (${why})` : ''}`
  }
  return m.replace(/^HTTP \d{3}:?\s*/, '').slice(0, 160) || 'an unknown error'
}

/** One "data: {...}" line of a stream as an object, or null for anything else (a comment, [DONE], broken JSON). A provider's own error is thrown. */
function parseLine(line) {
  if (!line.startsWith('data:')) return null
  const data = line.slice(5).trim()
  if (!data || data === '[DONE]') return null
  try {
    const j = JSON.parse(data)
    if (j.error) throw new Error(String(j.error.message || j.error))
    return j
  } catch (e) {
    if (e instanceof SyntaxError) return null
    throw e
  }
}

/** The pieces of a tool call arrive in parts (its name, then its arguments, a bit at a time): put them together by their place. */
function addToolParts(calls, parts) {
  for (const tc of parts) {
    const i = tc.index ?? 0
    if (!calls[i]) calls[i] = { id: '', name: '', args: '' }
    if (tc.id) calls[i].id = tc.id
    if (tc.function?.name) calls[i].name += tc.function.name
    if (tc.function?.arguments) calls[i].args += tc.function.arguments
  }
}

/** Reads one streamed completion: text and thinking go to the handlers as they arrive; returns the whole text and any tool calls. */
export async function readTurn(res, { onText, onThink }) {
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let text = ''
  const calls = []
  let model = '' // the model that really answered (a router such as openrouter/free names it in each chunk)
  const take = (line) => {
    const j = parseLine(line)
    if (j?.model) model = String(j.model)
    const d = j?.choices?.[0]?.delta
    if (!d) return
    const think = d.reasoning || d.reasoning_content
    if (think) onThink(String(think))
    if (d.content) {
      text += d.content
      onText(d.content)
    }
    addToolParts(calls, d.tool_calls || [])
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i = buf.indexOf('\n')
    while (i >= 0) {
      take(buf.slice(0, i).trim())
      buf = buf.slice(i + 1)
      i = buf.indexOf('\n')
    }
  }
  take(buf.trim())
  res.zodDone?.(model) // the request says how long it took, and which model answered (requester.js)
  return { text, calls: calls.filter((c) => c?.name), model }
}
