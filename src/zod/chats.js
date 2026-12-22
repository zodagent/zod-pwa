// Chats are the object's too: each one is a plain file, chats/<id>.md in Pi's folder (server/chat/chat-files.js). Whoever renames or removes
// one (the person in the canvas, or Zod through chat_rename / chat_delete) goes through here, so the files and every open window agree:
// `patch` tells the windows the list changed. Messages are written by the run engine as a chat goes; this only handles the chat as a thing.
import { getRun, listRuns, removeAllRuns, removeRun, updateRun } from '../server/chat/chat-files.js'

export const listChats = () => listRuns().map((r) => ({ id: r.id, title: r.title || 'New chat', at: r.createdAt || 0 }))

export function renameChat(id, title, { patch } = {}) {
  const name = String(title || '')
    .trim()
    .slice(0, 80)
  if (!name) throw new Error('a chat needs a title')
  if (!getRun(id)) throw new Error(`no chat ${id}`)
  let from = ''
  updateRun(id, (r) => {
    from = r.title || 'New chat'
    r.title = name
  })
  patch?.({ chats: listChats() })
  return { id, from, title: name }
}

export function removeChat(id, { patch } = {}) {
  if (!removeRun(id)) throw new Error(`no chat ${id}`)
  patch?.({ chats: listChats() })
  return { id }
}

export function clearChats({ patch } = {}) {
  const removed = listRuns().length
  removeAllRuns()
  patch?.({ chats: [] })
  return { removed }
}
