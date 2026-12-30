// Plain (non-streamed) words from the chat model: the summary of a long chat, and the `llm_write` tool. When the run belongs to a caller that brings its own model (st.writer, see
// hub-host/writer.js) the caller writes them instead of the provider.

export const SUMMARISE =
  'Summarise this earlier part of a chat in under 300 words: what the person wants, what was decided, what was done (tools used and what they returned), and anything still open. Plain sentences, no preamble.'

const STYLES = {
  answer: "Answer the person's latest request in full, using what the steps returned.",
  summarise: 'Summarise what the steps returned for the request, in a few lines.',
  draft: 'Write the draft the request asks for.',
  explain: 'Explain what the steps returned for the request, in plain words.',
  translate: 'Translate what the request asks to be translated; keep names and numbers.',
}

export function createWords({ fetchImpl }) {
  /** One plain, non-streamed answer from the chat model. */
  async function askModel({ base, model, key }, system, text, signal) {
    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: text },
        ],
      }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json())?.choices?.[0]?.message?.content || ''
  }
  /** The words, from the run's own writer when it has one. */
  const wordsFor = (st, kind, system, text) =>
    st.writer ? st.writer.words(st, kind, system, text) : askModel(st.provider, system, text, st.signal)

  /** The chat model as a tool: text written from the request and what the steps returned, handed back as the tool's result. */
  async function llmWrite(st, style) {
    const request = [...st.messages].reverse().find((m) => m.role === 'user')?.content || ''
    const material = st.messages
      .filter((m) => m.role === 'tool')
      .slice(-4)
      .map((m) => m.content)
      .join('\n---\n')
      .slice(0, 8000)
    try {
      const text = await wordsFor(
        st,
        'write',
        STYLES[style] || STYLES.answer,
        `Request:\n${request}\n\nWhat the steps returned:\n${material || '(nothing yet)'}`,
      )
      return [!!text.trim(), text.trim() || 'the model wrote nothing']
    } catch (e) {
      return [false, `the model could not write it: ${String(e?.message || e).slice(0, 120)}`]
    }
  }
  return { wordsFor, llmWrite }
}
