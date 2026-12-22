// Tests that start from "a saved document with these chats": chats are files now (src/server/chat/chat-files.js), so a `runs` list in a
// document is written as chat files, and `docWithRuns` reads the document the way GET /api/state answers it. The server modules are
// required at call time: a test sets its throwaway data folders first, and nothing here may load the store before that.
export function saveDoc(json, opts) {
  const { saveSettings } = require('../../src/server/core/settings.js')
  const { removeAllRuns, saveRun } = require('../../src/server/chat/chat-files.js')
  const doc = JSON.parse(json)
  const runs = doc.runs
  delete doc.runs
  if (doc.settings || opts?.replace) saveSettings(doc.settings || {})
  if (Array.isArray(runs) || opts?.replace) {
    removeAllRuns()
    for (const r of runs || []) saveRun({ type: 'direct', createdAt: Date.now(), messages: [], ...r })
  }
}

export function docWithRuns() {
  const { appSettings } = require('../../src/server/core/settings.js')
  const { listRuns } = require('../../src/server/chat/chat-files.js')
  return { settings: appSettings(), runs: listRuns() }
}
