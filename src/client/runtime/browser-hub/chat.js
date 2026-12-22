// A chat run inside the browser: the person's words go to their own model provider (an OpenAI-compatible address) and the answer streams back as
// the same events the server's run engine emits, so the page draws it exactly as it draws a server run. The chat is saved as the same markdown
// file (chats/<id>.md). No tools: files, shell, the browser and routines need the daemon or the app's server.
import { fromMarkdown, toMarkdown } from '../../../shared/chat-markdown.js'
import { isDefaultTitle, titleFromPrompt } from '../../../shared/text/chat-title.js'

const SYSTEM =
  "You are Zod, a helpful assistant running in the person's web browser. You answer in plain words. In this version you have no tools: " +
  'you cannot open files, run commands, use the browser or run routines. If asked for those, say they need the Zod daemon or the app on a computer.'

const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const rid = (p) => `${p}${Date.now()}${Math.random().toString(36).slice(2, 6)}`

/** What the person is told when the model did not answer (the server's wording). */
export function whyFailed(e, base) {
  const m = String(e?.message || e || '')
  if (e?.name === 'AbortError') return 'it was stopped'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m))
    return `the provider could not be reached from this browser (is ${base || 'its address'} up, and does it allow requests from web pages?)`
  const status = m.match(/^HTTP (\d{3})/)
  if (status?.[1] === '401' || status?.[1] === '403') return 'the provider refused the key'
  if (status?.[1] === '404') return 'the provider does not know that model or address'
  if (status?.[1] === '429') return 'the provider is rate limited'
  return m.replace(/^HTTP \d{3}:?\s*/, '').slice(0, 160) || 'an unknown error'
}

export function createChatRunner({ files, getSettings, getKey, emit, fetchImpl = (url, init) => fetch(url, init) }) {
  const active = new Map() // runId -> AbortController

  async function load(runId, prompt) {
    const text = await files.read(`chats/${runId}.md`)
    let run = null
    try {
      run = text ? fromMarkdown(text) : null
    } catch {
      run = null
    }
    run ||= { id: runId, title: '', type: 'direct', messages: [], createdAt: Date.now() }
    run.id = run.id || runId
    if (!run.messages.some((x) => x.role === 'user') && isDefaultTitle(run.title)) run.title = titleFromPrompt(prompt)
    return run
  }
  const save = (run) => {
    run.updatedAt = Date.now()
    return files.write(`chats/${run.id}.md`, toMarkdown(run))
  }

  async function say(runId, run, text) {
    const mid = rid('a')
    emit(runId, {
      kind: 'msg_start',
      runId,
      msg: {
        mid,
        role: 'assistant',
        text: '',
        time: clock(),
        streaming: true,
        toolRuns: [],
        senderId: 'assistant',
        senderName: 'Zod',
      },
    })
    emit(runId, { kind: 'token', runId, mid, text })
    emit(runId, { kind: 'msg_end', runId, mid })
    run.messages.push({ mid, role: 'assistant', text, time: clock(), senderId: 'assistant', senderName: 'Zod' })
  }

  async function execute(runId, prompt, extra, ctl) {
    const run = await load(runId, prompt)
    const settings = { ...getSettings(), ...(extra?.model ? { llmModel: extra.model } : {}) }
    const base = String(settings.llmBaseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
    const model = settings.llmModel
    const key = getKey('llmApiKey')
    const userMsg = {
      mid: rid('u'),
      role: 'user',
      text: String(prompt),
      time: clock(),
      senderId: 'human',
      senderName: 'You',
    }
    emit(runId, { kind: 'user_msg', runId, msg: userMsg })
    run.messages.push(userMsg)
    await save(run)

    const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.)/.test(base)
    if (!model || (!key && !local)) {
      await say(
        runId,
        run,
        `No model is linked${model ? ': there is no key for it' : ''}. [Link one in Settings › Model provider](#zod-search=in%3Amodel) (a free OpenRouter key works, or any OpenAI-compatible address such as Ollama or LM Studio) and send this again.`,
      )
      return finish(runId, run)
    }

    const history = run.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim() && !m.error)
      .map((m) => ({ role: m.role, content: String(m.text) }))
    const mid = rid('a')
    let text = ''
    let started = false
    const start = () => {
      if (started) return
      started = true
      emit(runId, {
        kind: 'msg_start',
        runId,
        msg: {
          mid,
          role: 'assistant',
          text: '',
          time: clock(),
          streaming: true,
          toolRuns: [],
          senderId: 'assistant',
          senderName: 'Zod',
        },
      })
    }
    try {
      const res = await fetchImpl(`${base}/chat/completions`, {
        method: 'POST',
        signal: ctl.signal,
        headers: {
          'content-type': 'application/json',
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          'x-title': 'Zod',
        },
        body: JSON.stringify({ model, stream: true, messages: [{ role: 'system', content: SYSTEM }, ...history] }),
      })
      if (!res.ok) {
        let said = ''
        try {
          said = (await res.json())?.error?.message || ''
        } catch {}
        throw new Error(`HTTP ${res.status}${said ? `: ${said}` : ''}`)
      }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (!data || data === '[DONE]') continue
          let j
          try {
            j = JSON.parse(data)
          } catch {
            continue
          }
          if (j.error) throw new Error(String(j.error.message || j.error))
          const d = j.choices?.[0]?.delta
          const think = d?.reasoning || d?.reasoning_content
          if (think) {
            start()
            emit(runId, { kind: 'thinking', runId, mid, text: String(think) })
          }
          if (d?.content) {
            start()
            text += d.content
            emit(runId, { kind: 'token', runId, mid, text: d.content })
          }
        }
      }
      if (!text.trim()) throw new Error('the model returned an empty answer')
      emit(runId, { kind: 'msg_end', runId, mid })
      run.messages.push({
        mid,
        role: 'assistant',
        text,
        time: clock(),
        senderId: 'assistant',
        senderName: 'Zod',
        model,
      })
    } catch (e) {
      if (started) emit(runId, { kind: 'msg_end', runId, mid })
      if (text.trim())
        run.messages.push({
          mid,
          role: 'assistant',
          text,
          time: clock(),
          senderId: 'assistant',
          senderName: 'Zod',
          model,
        })
      if (e?.name !== 'AbortError')
        await say(
          runId,
          run,
          `The model did not answer: ${whyFailed(e, base)}. Send it again in a moment, or pick another model in the box under the message.`,
        )
    }
    return finish(runId, run)
  }

  async function finish(runId, run) {
    await save(run)
    emit(runId, { kind: 'done', runId })
  }

  return {
    running: () => [...active.keys()],
    stop(runId) {
      active.get(runId)?.abort()
      return active.has(runId)
    },
    /** Starts the run and returns at once; the events say how it goes. */
    start(runId, prompt, extra = {}) {
      if (active.has(runId)) return { ok: false, error: 'this chat is already answering' }
      const ctl = new AbortController()
      active.set(runId, ctl)
      emit(runId, { kind: 'run_state', runId, active: true })
      execute(runId, prompt, extra, ctl)
        .catch((e) => emit(runId, { kind: 'error', runId, text: String(e?.message || e) }))
        .finally(() => {
          active.delete(runId)
          emit(runId, { kind: 'run_state', runId, active: false })
        })
      return { ok: true }
    },
  }
}
