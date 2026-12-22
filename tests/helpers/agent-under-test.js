// The agent the tests drive. Some tests script their model with the faux provider the old harness tests used: it is served here as an
// OpenAI-compatible HTTP stream, which is what the engine's model client reads.
const textOf = (c) =>
  typeof c === 'string'
    ? c
    : (c || [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('')

function toPiMessages(messages) {
  const out = []
  for (const m of messages) {
    if (m.role === 'system') continue
    if (m.role === 'user')
      out.push({
        role: 'user',
        content:
          typeof m.content === 'string'
            ? m.content
            : m.content.map((b) => (b.type === 'image_url' ? { type: 'image', data: '', mimeType: 'image/png' } : b)),
        timestamp: 0,
      })
    else if (m.role === 'assistant')
      out.push({
        role: 'assistant',
        content: [
          ...(m.content ? [{ type: 'text', text: m.content }] : []),
          ...(m.tool_calls || []).map((c) => ({
            type: 'toolCall',
            id: c.id,
            name: c.function.name,
            arguments: JSON.parse(c.function.arguments || '{}'),
          })),
        ],
        api: 'x',
        provider: 'x',
        model: 'x',
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp: 0,
      })
    else if (m.role === 'tool')
      out.push({
        role: 'toolResult',
        toolCallId: m.tool_call_id,
        toolName: 'x',
        content: [{ type: 'text', text: m.content }],
        isError: false,
        timestamp: 0,
      })
  }
  return out
}

const sse = (chunks) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const x of chunks)
          c.enqueue(new TextEncoder().encode(`data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`))
        c.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )

const fetchFromProvider = (providerFn) => async (_url, init) => {
  const provider = providerFn()
  const body = JSON.parse(init.body)
  const system = body.messages.find((m) => m.role === 'system')
  const context = {
    messages: toPiMessages(body.messages),
    tools: body.tools || [],
    ...(system ? { systemPrompt: textOf(system.content) } : {}),
  }
  const msg = await provider.streamSimple(provider.getModels()[0], context, { signal: init.signal }).result()
  if (msg.stopReason === 'error') return new Response(String(msg.errorMessage || 'error'), { status: 500 })
  const chunks = []
  const calls = msg.content.filter((b) => b.type === 'toolCall')
  const text = msg.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
  if (text) chunks.push({ choices: [{ delta: { content: text } }] })
  for (const [i, c] of calls.entries()) {
    const call = { index: i, id: c.id, function: { name: c.name, arguments: JSON.stringify(c.arguments) } }
    chunks.push({ choices: [{ delta: { tool_calls: [call] } }] })
  }
  chunks.push(
    { choices: [{ delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] },
    { choices: [], usage: { prompt_tokens: msg.usage?.input || 10, completion_tokens: msg.usage?.output || 1 } },
    '[DONE]',
  )
  return sse(chunks)
}

export async function loadAgent() {
  const H = await import('../../src/server/agent/engine-host.js')
  return { ...H, __useProvider: (fn) => H.__useFetch(fn ? fetchFromProvider(fn) : null) }
}
