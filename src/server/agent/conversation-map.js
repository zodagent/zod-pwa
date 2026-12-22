// ── Which agent conversation answers which chat, and back ───────────────────────────────────────────────────────────────────────
// Two tiny files per pair, in <pi folder>/links (in the journal's folder, so the backup takes them with it): chat-<chat id>.txt holds the conversation's number, conversation-<number>.txt holds
// the chat's id. Both are read by every thread, so they are files and not a variable in one process.

import { join } from 'node:path'
import { statePath } from '../core/data-root.js'
import { fileName, readText, writeAtomic } from '../core/files.js'

const chatFile = (runId) => join(statePath('journal', 'links'), `chat-${fileName(runId)}.txt`)
const convFile = (id) => join(statePath('journal', 'links'), `conversation-${fileName(id)}.txt`)
const read = (path) => (readText(path) ?? '').trim()

/** The chat a conversation answers ('' when unknown). */
export const chatOf = (convId) => read(convFile(convId))

export function linkConversation(runId, convId) {
  writeAtomic(chatFile(runId), `${convId}\n`)
  writeAtomic(convFile(convId), `${runId}\n`)
}

// The conversation that owns a kind of background work (the queued runs, the model provider's tasks): made once, remembered here.
const homeFile = (name) => join(statePath('journal', 'links'), `home-${fileName(name)}.txt`)
export const homeConversation = (name) => Number(read(homeFile(name))) || 0
export const saveHomeConversation = (name, convId) => writeAtomic(homeFile(name), `${convId}\n`)
