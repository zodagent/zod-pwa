// ── What a person does in the window and the agent could not yet: start a chat, write in a chat, choose the folder, look for an update ──────────────
// Family `app`, added by registerAppCapabilities. A message starts a real run (the model answers, its tools may act), so sending is `exec` and asks;
// the run it starts has the authority of the chat that sent it and never more (a read-only chat starts nothing). The working folder is where the
// agent may read, change and run commands, so the agent may only move between folders the person already added (app.folders_list); a new one is
// chosen in the window, and the generic settings door refuses `workFolder` (shared/person-only.js). Installing an update is an external change.
import { defineCapability } from '../../shared/capability/kernel.js'
import { clip } from '../../shared/text/clip.js'
import { pushChats } from '../agent/chat-push.js'
import { chatOf } from '../agent/conversation-map.js'
import { createRunAuthority, runAuthorityFor } from '../agent/run-authority.js'
import { getRun, updateRun } from '../chat/chat-files.js'
import { effectiveSettings } from '../core/folder-settings.js'
import { appSettings, updateSettings } from '../core/settings.js'
import { read as readWorkspace } from '../core/workspace.js'
import { boundUpdater } from '../desktop/update-bridge.js'
import { getHub } from '../hub/host.js'

const MAX_MESSAGE = 20000
const trim = (p) => String(p || '').replace(/[\\/]+$/, '')

/** The folders the person added (workspace/projects.json): { id, name, folder }. */
const known = () => {
  try {
    const doc = JSON.parse(readWorkspace('projects.json') || '{}')
    return (Array.isArray(doc.projects) ? doc.projects : []).filter((p) => p?.folder)
  } catch {
    return []
  }
}

/** Start a run in chat `id` with `text`, with the authority of the chat that asked (never more). */
async function startRun(id, text, ctx) {
  const hub = getHub()
  if (!hub?.startChat) throw new Error('writing in a chat needs the running app (there is no server to start it)')
  const from = ctx?.api?.conversationId ? runAuthorityFor(ctx.api.conversationId) : null
  if (from?.readOnly) throw new Error('this chat is read-only: it cannot start a run')
  const authority = createRunAuthority({
    source: from?.source || 'agent',
    attended: from?.attended === true,
    tools: from?.tools || null,
  })
  const started = await hub.startChat(
    {
      runId: id,
      requestId: `${id}-${Date.now().toString(36)}`,
      mode: 'chat',
      prompt: text,
      settings: effectiveSettings(),
    },
    authority,
  )
  if (!started?.ok) throw new Error(started?.error || 'the chat could not start')
  return started
}

const messageOf = (a) => {
  const text = String(a?.message ?? '').trim()
  if (!text) throw new Error('message is what to write in the chat')
  if (text.length > MAX_MESSAGE) throw new Error(`message is longer than ${MAX_MESSAGE} characters`)
  return text
}

export const doCapabilities = () => [
  defineCapability({
    id: 'app.chat_new',
    summary:
      'Start a new chat, and send its first message so the agent answers there: { message, title? }. Not for writing in a chat that exists (chat_send).',
    input: { message: 'string', title: 'string?' },
    risk: 'exec',
    confirm: (a) => `Start a new chat and send: ${clip(String(a?.message || ''), 80)}`,
    run: async (a, ctx) => {
      const text = messageOf(a)
      const id = `d${Date.now().toString(36)}`
      const title = clip(
        String(a?.title || text)
          .replace(/\s+/g, ' ')
          .trim(),
        60,
      )
      if (!getHub()?.startChat) throw new Error('a new chat needs the running app (there is no server to start it)')
      updateRun(id, (r) => void (r.title = title), { create: true, title })
      try {
        await startRun(id, text, ctx)
      } catch (e) {
        throw new Error(String(e?.message || e))
      }
      pushChats(getHub())
      return { chat: id, title, started: true }
    },
  }),
  defineCapability({
    id: 'app.chat_send',
    summary:
      'Send a message to a chat that exists, as the person would: { id, message }. The agent answers there. Not the chat you are in, nor one answering now.',
    input: { id: 'string', message: 'string' },
    risk: 'exec',
    confirm: (a) => `Send to chat ${a?.id}: ${clip(String(a?.message || ''), 80)}`,
    run: async (a, ctx) => {
      const text = messageOf(a)
      const id = String(a?.id || '')
      if (!getRun(id)) throw new Error(`no chat ${id}; app.chats_list lists them`)
      if (ctx?.api?.conversationId && chatOf(ctx.api.conversationId) === id)
        throw new Error('that is the chat you are in: answer here instead of sending to it')
      if (getHub()?.isChatActive?.(id)) throw new Error('that chat is answering now: send when it has finished')
      await startRun(id, text, ctx)
      pushChats(getHub())
      return { chat: id, sent: true }
    },
  }),
  defineCapability({
    id: 'app.folder_use',
    summary:
      'Work in one of the folders the person added (a path, id or name from folders_list). A new folder they choose themselves.',
    input: { folder: 'string' },
    risk: 'write',
    confirm: (a) => `Work in the folder ${a?.folder}`,
    run: (a) => {
      const want = String(a?.folder || '').trim()
      if (!want) throw new Error('folder is a path, id or name from app.folders_list')
      const p = known().find((x) => x.id === want || x.name === want || trim(x.folder) === trim(want))
      if (!p)
        throw new Error('that folder is not one the person added: they choose a new folder themselves, in the window')
      const folder = trim(p.folder)
      const before = appSettings().workFolder || ''
      updateSettings((s) => ({ ...s, workFolder: folder }))
      return { folder, name: p.name, was: before }
    },
  }),
  defineCapability({
    id: 'app.update_check',
    summary:
      'Is there a newer Zod? { current, available, version, notes, state }. Only looks; app.update_install fetches it.',
    input: {},
    risk: 'read',
    run: async () => {
      const u = boundUpdater()
      if (!u) return { error: 'this run has no updater (it only runs inside the app)' }
      const r = await u.check()
      return {
        current: u.getVersion(),
        available: !!(r?.available || r?.restart),
        version: r?.version || null,
        notes: r?.notes || '',
        state: u.getStatus().state,
        ...(r?.disabled ? { disabled: true } : {}),
        ...(r?.error ? { error: r.error } : {}),
      }
    },
  }),
  defineCapability({
    id: 'app.update_install',
    summary:
      'Download the newer Zod that update_check found; it takes effect when Zod restarts (it does that by itself when idle). Asks first.',
    input: {},
    risk: 'external',
    confirm: () => 'Download the Zod update now (it takes effect when Zod restarts)',
    run: async () => {
      const u = boundUpdater()
      if (!u) return { error: 'this run has no updater (it only runs inside the app)' }
      const before = u.getStatus()
      if (before.state !== 'available')
        return { error: `there is no update to download (state: ${before.state})`, state: before.state }
      await u.apply({ restart: false })
      const now = u.getStatus()
      return { state: now.state, version: now.info?.version || null, ...(now.error ? { error: now.error } : {}) }
    },
  }),
]
