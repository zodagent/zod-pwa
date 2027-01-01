// The chats as the agent and the window both handle them: a chat is chats/<id>.md (its journal is journal/<id>.md). Every change is told to the open window
// (the list as a state_patch; what only a window can do, such as moving a chat into a folder, as a ui_command).
import { fromMarkdown, toMarkdown } from '../../../shared/chat-markdown.js'
import { estimateTokens } from './compress.js'
import { folderMeta } from './scope.js'

const ID = /^[\w.-]{1,80}$/

export function createChats({ files, emit, complete, stop = async (_id) => {}, fixedSize = async () => ({}) }) {
  const path = (id) => `chats/${id}.md`
  const read = async (id) => {
    const t = await files.read(path(id))
    try {
      return t ? fromMarkdown(t) : null
    } catch {
      return null
    }
  }
  /** [{ id, title, updated, folder, messages }], newest first. */
  async function list() {
    const out = []
    for (const e of await files.list('chats')) {
      if (e.dir || !e.name.endsWith('.md')) continue
      const run = await read(e.name.slice(0, -3))
      if (run?.id)
        out.push({
          id: run.id,
          title: run.title || 'New chat',
          updated: run.updatedAt || 0,
          folder: run.folder || '',
          messages: (run.messages || []).length,
        })
    }
    return out.sort((a, b) => b.updated - a.updated)
  }
  const told = async () =>
    emit('', { kind: 'state_patch', patch: { chats: (await list()).map((c) => ({ id: c.id, title: c.title })) } })
  const save = (run) => files.write(path(run.id), toMarkdown({ ...run, updatedAt: Date.now() }))

  async function create({ title = 'New chat', folder = '' } = {}) {
    const id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    await save({
      id,
      title: String(title).slice(0, 120) || 'New chat',
      type: 'direct',
      messages: [],
      createdAt: Date.now(),
      ...(folder ? folderMeta(folder) : {}),
    })
    emit('', { kind: 'ui_command', action: 'refresh_chats' })
    return { ok: true, id }
  }
  async function rename(id, title) {
    const run = await read(id)
    if (!run) return { ok: false, error: `no chat "${id}"` }
    await save({ ...run, title: String(title || '').slice(0, 120) || run.title })
    await told()
    return { ok: true }
  }
  async function remove(id) {
    if (!ID.test(String(id)) || (await files.read(path(id))) === null) return { ok: false, error: `no chat "${id}"` }
    await stop(id) // a chat that is still answering is stopped first, or it would write itself back
    await files.remove(path(id))
    await files.remove(`journal/${id}.md`)
    await told()
    return { ok: true }
  }
  async function clear() {
    for (const c of await list()) await stop(c.id)
    for (const c of await list()) {
      await files.remove(path(c.id))
      await files.remove(`journal/${c.id}.md`)
    }
    await told()
    return { ok: true }
  }
  async function move(id, folder) {
    const run = await read(id)
    if (!run) return { ok: false, error: `no chat "${id}"` }
    await save({ ...run, ...(folder ? folderMeta(folder) : { folder: '', project: '' }) })
    emit('', { kind: 'ui_command', action: 'move_chat', params: { id, folder: folder || '' } })
    return { ok: true }
  }
  /** Summarise the older part of a chat into one message and keep the latest few. */
  async function compact(id, keep = 4) {
    const run = await read(id)
    if (!run || (run.messages || []).length <= keep + 2) return { ok: false, reason: 'Nothing to compact yet' }
    const old = run.messages.slice(0, -keep)
    const text = old
      .map((m) => `${m.role}: ${String(m.text || '').slice(0, 1500)}`)
      .join('\n')
      .slice(0, 24000)
    let summary = ''
    try {
      summary = (
        await complete(text, {
          system:
            'Summarise this earlier part of a chat in under 300 words: what the person wants, what was done and what it returned, and anything still open. Plain sentences, no preamble.',
        })
      ).trim()
    } catch (e) {
      return { ok: false, reason: `Could not summarise: ${String(e?.message || e).slice(0, 120)}` }
    }
    if (!summary) return { ok: false, reason: 'The model gave no summary' }
    const fixed = await fixedSize()
    const base = Number(fixed.prompt || 0) + Number(fixed.tools || 0)
    const tokens = (ms) => base + estimateTokens((ms || []).map((m) => ({ role: m.role, content: m.text })))
    const before = tokens(run.messages)
    const kept = [
      { role: 'assistant', text: `Summary of the earlier part of this chat:\n\n${summary}`, time: '' },
      ...run.messages.slice(-keep),
    ]
    const after = tokens(kept)
    await save({ ...run, messages: kept, context: after })
    emit('', { kind: 'ui_command', action: 'refresh_chats' })
    return {
      ok: true,
      before,
      after,
      freed: Math.max(0, before - after),
      window: Number(fixed.window) || 128000,
      by: 'plain summary',
      tail: keep,
    }
  }
  /** POST /flow/zod/chats: the window's own delete, rename and clear. */
  async function op(body = {}) {
    if (body.op === 'delete') return remove(String(body.id || ''))
    if (body.op === 'rename') return rename(String(body.id || ''), body.title)
    if (body.op === 'clear') return clear()
    return { ok: false, error: 'op is delete, rename or clear' }
  }
  return { list, create, rename, remove, clear, move, compact, op }
}
