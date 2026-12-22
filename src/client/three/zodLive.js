// ── zodLive: the three.js client's line to the real Zod server ─────────────────────────────────────────────────────────────────────
// canvasApp.js draws everything; this file is the only place that talks to the server. It starts a chat run (POST /api/chat) and turns the
// run's event stream (/zod-chat) into the message objects canvasApp.js already draws. `applyEvent` is pure (no DOM, no network) so the unit
// tests drive it with plain event objects; `createLive` is the thin part that owns the fetch and the WebSocket.

import { searchIn } from '../../shared/chat-markdown.js'
import { friendlyError } from '../../shared/friendly-error.js'
import { attachPayload, notePayload, noteUsage } from './canvas/payloads.js'
import { G } from './canvas/shared.js'
import {
  createFiles,
  readChats,
  readHistory,
  readNotifications,
  readProjects,
  readRoutines,
  readSettings,
  readShortcuts,
} from './zodFiles.js'
import { now, settingsBody, toolLabel } from './zodLiveMap.js'

export * from './zodLiveMap.js'

/** Event kinds that mean "this run is over". */
const END = new Set(['done', 'error'])

/** A message the way canvasApp.js draws it. */
function newReply(model, mid) {
  // `smooth`: the window types this reply out at an even pace behind what has arrived (chatView.js); `streaming` is true until the run ends
  return {
    r: 'a',
    t: '',
    shown: 0,
    ts: now(),
    model: model || '',
    thinking: true,
    mid,
    steps: [],
    tools: [],
    smooth: true,
    streaming: true,
  }
}

function onTool(msg, e) {
  if (e.kind === 'tool_start') {
    msg.tools.push({ ...e.run })
    msg.steps.push(toolLabel(e.run))
    return true
  }
  const run = msg.tools.find((x) => x.id === e.rid)
  if (!run) return false
  Object.assign(run, e.patch)
  return true
}

/** Each handler gets (list, live, e, model, m) where `m` is the reply being written for this run, and returns true if the screen moved. */
const HANDLERS = {
  user_msg(list, _live, e) {
    const last = list[list.length - 1]
    if (e.msg && !(last && last.r === 'u' && last.t === e.msg.text)) list.push({ r: 'u', t: e.msg.text, ts: now() })
    return true
  },
  msg_start(list, live, e, model) {
    const mid = e.msg?.mid
    // The same bubble again (the run a restart cut off was picked up again and writes into it): it goes on being written in place, so
    // its partial words and its "Interrupted" mark are cleared rather than a second reply appearing beside them.
    const found = mid ? list.find((x) => x.r === 'a' && x.mid === mid) : null
    // only one reply is ever being written: whatever else was left streaming (its end never reached this window) is finished off
    for (const x of list) if (x !== found) x.streaming = false
    const m = found || newReply(model, mid)
    if (found) {
      m.t = ''
      m.shown = 0
      m.smooth = true // shown by typing it out again from the start
      m.thinking = true
      m.streaming = true
      m.error = undefined
      m.approval = undefined // an approval card the restart left hanging: nobody can answer it any more
      m.thought = ''
      m.steps = []
      m.tools = []
      m.model = model || m.model
    }
    live.set(e.runId, m)
    if (!found) list.push(m)
    attachPayload(e.runId, m.mid)
    return true
  },
  payload(_list, _live, e, _model, m) {
    notePayload(e.runId, e.payload)
    if (m) attachPayload(e.runId, m.mid) // the reply's bubble was already open when the turn began
    return false
  },
  usage(_list, _live, e) {
    if (e.usage) noteUsage(e.runId, e.usage)
    return false
  },
  self_msg(list, _live, e, model) {
    if (!e.msg || list.some((x) => x.mid === e.msg.mid)) return false
    const m = newReply(model, e.msg.mid)
    m.t = e.msg.text || ''
    m.shown = m.t.length
    m.thinking = false
    list.push(m)
    return true
  },
  thinking(_list, _live, e, _model, m) {
    if (!m) return false
    m.thought = `${m.thought ? `${m.thought} ` : ''}${e.text || ''}`.slice(-4000)
    return true
  },
  token(_list, _live, e, _model, m) {
    if (!m) return false
    m.t += e.text || ''
    m.thinking = false
    return true
  },
  tool_start: (_l, _v, e, _m, m) => (m ? onTool(m, e) : false),
  decision: (_l, _v, e, _m, m) => (m ? onTool(m, { ...e, kind: 'tool_start' }) : false), // a decision of the decision model is a row among the steps
  tool_end: (_l, _v, e, _m, m) => (m ? onTool(m, e) : false),
  confirm(_list, _live, e, _model, m) {
    if (!m) return false
    m.approval = { id: e.id, text: e.text, state: 'pending', choices: Array.isArray(e.choices) ? e.choices : null }
    return true
  },
  confirm_resolved(list, _live, e) {
    for (const x of list)
      if (x.approval && x.approval.id === e.id) x.approval.state = e.choice ? 'chosen' : e.ok ? 'allowed' : 'denied'
    return true
  },
  msg_end(_list, live, e, _model, m) {
    if (!m) return false
    m.thinking = false
    m.streaming = false
    live.delete(e.runId)
    G.themeFromChat?.(m.t)
    return true
  },
  error(list, live, e, model, m) {
    const text = friendlyError(e.text || 'The run failed.')
    if (m) {
      m.thinking = false
      m.streaming = false
      m.shown = m.t.length
      m.error = text
      live.delete(e.runId)
    } else list.push({ r: 'a', t: text, shown: text.length, ts: now(), model, error: text, steps: [], tools: [] })
    return true
  },
}

/**
 * Apply one server event to a chat. `list` is the chat's message array, `live` the Map of runId -> the reply being written.
 * Returns { changed, ended }: `changed` = something on screen moved, `ended` = the run is over (send the next queued message).
 */
export function applyEvent(list, live, e, model = '') {
  if (!e || typeof e !== 'object') return { changed: false, ended: false }
  const handle = HANDLERS[e.kind]
  const changed = handle ? handle(list, live, e, model, live.get(e.runId)) : false
  return { changed, ended: END.has(e.kind) }
}

/**
 * The connection. `base` is the server origin (the page's own origin by default). `fetchImpl` and `WebSocketImpl` are injectable
 * so tests need no network.
 */
export function createLive({
  base = '',
  fetchImpl = (...a) => fetch(...a),
  WebSocketImpl = typeof WebSocket === 'undefined' ? null : WebSocket,
  source = null,
} = {}) {
  const files = createFiles(fetchImpl, base)
  /** What the window shows from the files: the settings, the chats and the notifications, in the shape GET /api/state once had. */
  const saved = async () => {
    const [settings, runs, items, projects, shortcuts] = await Promise.all([
      readSettings(files),
      readChats(files),
      readNotifications(files),
      readProjects(files),
      readShortcuts(files),
    ])
    return { ok: true, data: { settings, runs, projects, shortcuts, notifications: { items } } }
  }
  const listeners = new Set()
  let ws = null
  let up = false
  let closed = false

  // `source(fn)` lets the page hand over its own event stream (the app's chat client, which also knows the desktop window's secret);
  // with none, this opens its own WebSocket to the page's origin.
  function connect() {
    if (source) {
      source((e) => {
        for (const fn of listeners) fn(e)
      })
      up = true
      return
    }
    if (closed || !WebSocketImpl) return
    try {
      ws = new WebSocketImpl(`${(base || location.origin).replace(/^http/, 'ws')}/zod-chat`)
    } catch {
      setTimeout(connect, 3000)
      return
    }
    ws.onopen = () => {
      up = true
    }
    ws.onmessage = (ev) => {
      let m
      try {
        m = JSON.parse(ev.data)
      } catch {
        return
      }
      if (m && m.type === 'chat' && m.event)
        for (const fn of listeners) fn({ ...m.event, runId: m.runId || m.event.runId })
    }
    ws.onclose = () => {
      up = false
      if (!closed) setTimeout(connect, 3000)
    }
    ws.onerror = () => {
      try {
        ws.close()
      } catch {}
    }
  }

  const json = async (path, body, method) => {
    const r = await fetchImpl(base + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    return r.json()
  }

  return {
    connect,
    connected: () => up,
    /** Called with every server event. Returns a function that stops listening. */
    onEvent(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    /** Start a run for chat `runId`. Resolves { ok, error }. */
    send: (runId, prompt, extra = {}) => json('/api/chat', { runId, prompt, ...extra }),
    stop: (runId) => json('/api/stop', { runId }),
    answer: (id, ok, choice = '') => json('/api/confirm', { id, ok, choice }),
    running: () => json('/api/running'),
    folderSettings: (folder) => json(`/api/folder-settings?folder=${encodeURIComponent(folder)}`),
    saveFolderSettings: (folder, settings) => json('/api/folder-settings', { folder, settings }),
    updater: () => json('/api/updater/status'),
    checkUpdate: () => json('/api/updater/check', {}),
    applyUpdate: () => json('/api/updater/apply', {}),
    todos: async () => [], // the model keeps no to-do list any more
    workspace: () => json('/api/workspace'),
    workspaceTree: (path) => json(`/api/workspace/tree?path=${encodeURIComponent(path || '.')}`),
    workspaceFind: (q) => json(`/api/workspace/find?q=${encodeURIComponent(q)}`),
    workspaceFile: (path) => json(`/api/workspace/file?path=${encodeURIComponent(path)}`),
    browseFolders: (path) => json(`/api/workspace/browse?path=${encodeURIComponent(path || '')}`),
    terminalStop: (id) => json('/api/terminal/stop', { id }),
    folders: () => json('/flow/zod/routines'),
    /** switch ({ on }) | save | remove | undo | approve | describe, on one routine folder by name; safe turns every routine's powers off */
    folderOp: (op, name, extra = {}) => json('/flow/zod/routines', { op, name, ...extra }),
    network: () => json('/api/network'),
    gitBackup: () => json('/api/backup/git'),
    gitLink: (o) => json('/api/backup/git/link', o),
    gitPush: () => json('/api/backup/git/push', {}),
    gitPull: () => json('/api/backup/git/pull', {}),
    gitUnlink: () => json('/api/backup/git/unlink', {}),
    /** add | read | readAll | dismiss | clear */
    noteOp: (op, extra = {}) => json('/api/notifications/op', { op, ...extra }),
    terminal: () => json('/api/terminal'),
    zodObject: () => json('/flow/zod'),
    inspect: (id) => json(`/flow/zod/inspect?path=${encodeURIComponent(`capabilities.${id}`)}`),
    extend: (id, source, extra = {}) => json('/flow/zod/extend', { id, source, ...extra }),
    chats: () => json('/flow/zod/chats'),
    chatOp: (op, id, title) => json('/flow/zod/chats', { op, id, title }),
    reportUi: (state) => json('/flow/zod/ui', state),
    self: () => json('/flow/zod/self'),
    callExt: (id, input) => json('/flow/zod/call', { id, input }),
    setPolicy: (keys, policy) => json('/flow/zod/policy', { keys, policy }),
    files,
    savedDocument: async () => (await saved()).data,
    clearChats: () => json('/flow/zod/chats', { op: 'clear' }),
    searchRuns: async (q) => ({ results: searchIn(await readChats(files), q) }),
    connectors: async () => (await json('/api/connectors')).servers || [],
    catalog: async () => (await json('/api/connectors/catalog')).mcp || [],
    /** connect | disconnect, on one connector by id */
    connectorOp: (id, act) => json(`/api/connectors/${encodeURIComponent(id)}/${act}`, {}),
    contextWindow: async () => (await json('/flow/llm/window')).window || 128000,
    compact: (runId) => json('/api/compact', { runId }),
    schedules: () => readRoutines(files),
    history: (ref) => readHistory(files, ref),
    /** run | toggle | remove | save, on one routine by id */
    routineOp: (op, ref, extra = {}) => json('/api/schedules/op', { op, ref, ...extra }),
    state: saved,
    /** Is a model linked? Resolves { ready, name } from /api/unified. */
    models: (which, model = '') =>
      json(
        which === 'decision' || which === 'writer'
          ? `/api/models?for=${which}${model ? `&model=${encodeURIComponent(model)}` : ''}`
          : '/api/models',
      ),
    /** The window's labels in another language: what is kept, and the missing ones translated by the linked model. */
    i18n: (lang) => json(`/api/i18n?lang=${encodeURIComponent(lang)}`),
    i18nAsk: (lang, name, strings) => json('/api/i18n', { lang, name, strings }),
    /** The decision benchmark, run on the server with the saved decision model and key. */
    benchmark: (model = '') => json(`/api/models?for=benchmark${model ? `&model=${encodeURIComponent(model)}` : ''}`),
    linked: async () => (await json('/api/unified')).model || { ready: false, name: '' },
    /** Save settings keys (see SETTING_KEYS) without touching anything else. */
    async saveSettings(changes) {
      const cur = await saved()
      return json('/api/state', settingsBody(cur.data, changes))
    },
    close() {
      closed = true
      try {
        ws?.close()
      } catch {}
    },
  }
}
