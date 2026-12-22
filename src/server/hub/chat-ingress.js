import { createRunAuthority } from '../agent/run-authority.js'

const text = (value, max = 100000) => String(value || '').slice(0, max)

const filesOf = (body) =>
  (Array.isArray(body.files) ? body.files : [])
    .filter((file) => file?.id)
    .slice(0, 20)
    .map((file) => ({
      id: text(file.id, 200),
      name: text(file.name, 120),
      type: text(file.type, 120),
      sizeText: text(file.sizeText, 80),
    }))

export function createRequestMemory() {
  const started = new Map()
  return {
    duplicate(requestId) {
      const seen = requestId ? started.get(requestId) : null
      return seen && Date.now() - seen.at <= 10 * 60 * 1000 ? { ok: true, runId: seen.runId, duplicate: true } : null
    },
    remember(requestId, runId) {
      if (!requestId) return
      const now = Date.now()
      for (const [key, value] of started) if (now - value.at > 10 * 60 * 1000 || started.size > 500) started.delete(key)
      started.set(requestId, { runId, at: now })
    },
  }
}

export function prepareChatRequest(input, { remote = false, authenticated = false, settings } = {}) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const prompt = text(body.prompt)
  const authority = createRunAuthority({
    source: remote ? 'remote' : 'ui',
    attended: !remote,
    readOnly: remote && !authenticated,
    instructions: null,
    tools: null,
  })
  return {
    runId: text(body.runId, 200),
    requestId: text(body.requestId, 120),
    mode: 'chat',
    prompt,
    taskName: text(body.taskName, 120),
    context: text(body.context, 20000),
    files: filesOf(body),
    settings,
    authority,
  }
}

/**
 * The hub's registry of the chats it is answering (`activeChats`): how a window asks whether one is, and how a run the agent picked up by
 * itself after a restart is taken into it. chatStart does that for a run a window started; nothing at all would register a resumed run,
 * so without this /api/running, the run_state events, Stop and the updater's "busy" would all see an idle chat while it is working.
 * `resumeActive` returns the release to call when the run ends, or null when a run of this chat is registered already: that one paints
 * its own events into the chat, so this one must not claim it too.
 */
export function chatRegistry(activeChats, markActive, markIdle) {
  return {
    isChatActive: (runId) => activeChats.has(runId),
    resumeActive: (runId, ctrl) => {
      if (activeChats.has(runId)) return null
      const entry = { worker: null, ctrl: ctrl || { stopped: false } }
      markActive(runId, entry)
      return () => {
        if (activeChats.get(runId) === entry) markIdle(runId)
      }
    },
  }
}
