// Background agents: a run of its own (its own chat, `agent-…`) that the decision model starts for a task and reads the answer of later. They run beside the
// chat and may only look: reading, searching and browsing are allowed, anything that changes something is refused (the chat runner enforces it).
import { fromMarkdown } from '../../../shared/chat-markdown.js'

const MAX_RUNNING = 3
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))

/** @param {{ files: any, running: (id: string) => boolean, start: (id: string, prompt: string, extra?: { persona?: string, only?: string[] | null, folder?: string }) => void }} o */
export function createAgents({ files, running, start }) {
  const started = new Set() // agents just started: counted even before their chat file is listed
  const ids = async () =>
    (await files.list('chats'))
      .filter((e) => !e.dir && e.name.startsWith('agent-') && e.name.endsWith('.md'))
      .map((e) => e.name.slice(0, -3))
  const load = async (id) => {
    try {
      return fromMarkdown((await files.read(`chats/${id}.md`)) || '')
    } catch {
      return null
    }
  }
  const lastAnswer = (run) =>
    [...(run?.messages || [])].reverse().find((m) => m.role === 'assistant' && String(m.text || '').trim())?.text || ''

  /** [ok, words]: starts one (at most three at a time; an agent cannot start another). */
  async function spawn({ task, persona = '', only = null }, settings) {
    const text = String(task || '').trim()
    if (!text) return [false, 'say what the agent should do']
    if (settings.subAgent) return [false, 'a background agent cannot start another']
    const all = new Set([...(await ids()), ...started])
    for (const id of started) if (!running(id)) started.delete(id)
    const live = [...all].filter(running).length
    if (live >= MAX_RUNNING)
      return [false, `${MAX_RUNNING} background agents are already working: read one with agent_result first`]
    const id = `agent-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    started.add(id) // in the same step as the check above, so agents started together cannot all pass it
    try {
      start(id, `Background task (look only, change nothing): ${text}`, {
        persona,
        only,
        folder: settings.workFolder || '',
      })
    } catch (e) {
      started.delete(id)
      throw e
    }
    return [true, `started ${id}. It works in the background and only looks. Read what it finds with agent_result.`]
  }

  async function list() {
    const rows = []
    for (const id of await ids()) {
      const run = await load(id)
      rows.push({
        id,
        task: clip(String(run?.messages?.[0]?.text || run?.title || '').replace(/^Background task[^:]*:\s*/, ''), 100),
        state: running(id) ? 'working' : lastAnswer(run) ? 'done' : 'stopped',
      })
    }
    return rows
  }

  async function result({ id }) {
    const run = await load(String(id))
    if (!run) return [false, `no background agent ${id}`]
    if (running(String(id))) return [true, 'it is still working: ask again in a moment']
    return [true, clip(lastAnswer(run) || 'it stopped without an answer', 6000)]
  }

  return { spawn, list, result }
}
