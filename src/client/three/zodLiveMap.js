// zodLiveMap: pure shapes between the server's answers and what the canvas draws (no network)

import { friendlyError } from '../../shared/friendly-error.js'

export const toolLabel = (run) => String(run?.doing || run?.name || 'Working').replace(/_/g, ' ')
export const now = () => Date.now()

// ── history: the server's saved chats, in the shape canvasApp.js draws ──────────────────────────────────────────────────────────────────
const fromStored = (m, at, model) => {
  const tools = Array.isArray(m.toolRuns) ? m.toolRuns : []
  if (m.role === 'user')
    return {
      r: 'u',
      t: String(m.text || ''),
      ts: at,
      files: (m.files || []).map((f) => f.name),
      fileRefs: (m.files || []).map((f) => ({ name: f.name, id: f.id || '', type: f.type || '' })),
    }
  const t = String(m.text || '')
  const msg = {
    r: 'a',
    t,
    shown: t.length,
    ts: at,
    model,
    mid: m.mid,
    thought: typeof m.thought === 'string' ? m.thought : '',
    steps: tools.map(toolLabel),
    tools: tools.map((x) => ({ ...x })),
  }
  if (m.error) msg.error = friendlyError(m.error.message || m.error)
  return msg
}

/**
 * Sub-agent chats go under the chat that started them: the list stays newest first, each parent is followed by its own sub-chats (a
 * sub-agent's sub-agents one level deeper), `indent` says how deep and `kids` how many a parent has. A chat whose parent is not in
 * the list stays at the top.
 */
function nestChats(list) {
  const ids = new Set(list.map((c) => c.id))
  const kids = {}
  const top = []
  for (const c of list) {
    if (c.parent && c.parent !== c.id && ids.has(c.parent)) (kids[c.parent] ||= []).push(c)
    else top.push({ ...c, parent: '' })
  }
  const out = []
  const seen = new Set()
  const walk = (c, depth) => {
    if (seen.has(c.id)) return
    seen.add(c.id)
    const own = kids[c.id] || []
    out.push({ ...c, indent: depth, kids: own.length })
    for (const k of own) walk(k, depth + 1)
  }
  for (const c of top) walk(c, 0)
  for (const c of list) if (!seen.has(c.id)) walk({ ...c, parent: '' }, 0) // a loop in the parents: never lose a chat
  return out
}

/** What kind of chat a saved run is, so the sidebar can give each kind its own icon (as the old app did). */
function kindOf(run, scheduled) {
  if (scheduled.has(run.id) || run.type === 'cron') return 'schedule'
  if (run.type === 'group') return 'group'
  if (run.type === 'routine') return 'routine' // a routine a chat ran: a chat of its own under that chat
  if (run.subagentOf || run.parentId || run.parent) return 'sub'
  return 'chat'
}

/** `data` is the body of GET /api/state. Returns { convs, msgs } for canvasApp.js; chats are newest first. */
export function chatsFromState(data, model = '') {
  const runs = Array.isArray(data?.runs) ? data.runs : []
  const scheduled = new Set((data?.crons || []).flatMap((c) => (c.runSessions || []).map((r) => r?.runId)))
  const convs = []
  const msgs = {}
  // newest activity first: a chat is placed, and its time shown, by when it last changed (run.updatedAt), not by when it was made
  const when = (r) => r?.updatedAt || r?.createdAt || 0
  const byNew = [...runs].sort((a, b) => when(b) - when(a))
  for (const run of byNew) {
    if (!run?.id) continue
    convs.push({
      id: run.id,
      title: run.title || 'New chat',
      g: 1,
      ts: when(run),
      kind: kindOf(run, scheduled),
      parent: run.subagentOf || '',
      project: run.project || '',
      folder: run.folder || '',
      ctx: run.context || 0,
    })
    const base = run.createdAt || 0
    msgs[run.id] = (run.messages || [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
      .map((m, i) => fromStored(m, base + i, model))
  }
  return { convs: nestChats(convs), msgs }
}

/** Pick the server-owned settings out of the page's settings object. The canvas calls the mode `theme` and the color theme `cTheme`. */
export const serverSettings = (s) => {
  // the whole flat settings object goes both ways: every plain value, so the object and the window never disagree
  const out = Object.fromEntries(
    Object.entries(s || {}).filter(
      ([k, v]) => !['theme', 'cTheme'].includes(k) && ['string', 'number', 'boolean'].includes(typeof v),
    ),
  )
  if (s && 'theme' in s) out.appearance = s.theme
  if (s && 'cTheme' in s) out.colorTheme = s.cTheme === 'zod' ? 'default' : s.cTheme
  return out
}

/** What the server says about the look, in the canvas's own words (appearance -> theme, colorTheme -> cTheme). */
export const displayFromServer = (s = {}) => ({
  ...(s.appearance ? { theme: s.appearance } : {}),
  ...(s.colorTheme ? { cTheme: s.colorTheme === 'default' ? 'zod' : s.colorTheme } : {}),
})

/**
 * The body for POST /api/state that changes `changes` in the saved settings and nothing else. The $keep flags tell the server to
 * keep its own routines and notifications (it writes those itself), so a settings save can never overwrite them.
 */
export function settingsBody(data, changes) {
  const doc = { ...(data || {}) }
  for (const k of ['runs', 'crons', 'notifications']) delete doc[k]
  doc.settings = { ...(doc.settings || {}), ...serverSettings(changes) }
  return { ...doc, $keepCrons: true, $keepNotifications: true }
}

// ── routines: the server's schedules in the shape canvasApp.js draws ─────────────────────────────────────────────────────────────────────
const STATUS = { error: 'failed', running: 'running' }

/** `list` is GET /api/schedules -> schedules. */
export function routinesFromList(list) {
  return (Array.isArray(list) ? list : [])
    .filter((c) => c?.id)
    .map((c) => ({
      id: c.id,
      title: c.title || 'Untitled routine',
      goal: c.what || '',
      mode: c.mode || 'manual',
      time: c.time || '',
      weekday: c.weekday ?? 0,
      days: c.days || [],
      intervalSec: c.intervalSec,
      datetime: c.datetime || '',
      script: c.hasScript ? '(a script, run with no model)' : '',
      on: c.enabled !== false,
      builtin: String(c.id).startsWith('builtin-'),
      grants: [],
      status: c.status || 'idle',
      lastRunAt: c.lastRunAt || null,
      nextRunAt: c.nextRunAt || null,
      lastResult: c.lastResult || '',
    }))
}

/** One run row per saved invocation of a routine (GET /api/schedules/history). */
export function runsFromHistory(routine, history) {
  const list = Array.isArray(history?.invocations) ? history.invocations : []
  return list.map((v) => {
    const at = Date.parse(v.startedAt || v.createdAt || '') || Number(v.startedAt) || Number(v.createdAt) || 0
    const end = Date.parse(v.finishedAt || '') || Number(v.finishedAt) || 0
    return {
      id: v.id,
      rid: routine.id,
      title: routine.title,
      t: at,
      status: STATUS[v.status] || (v.status === 'done' || v.status === 'ok' ? 'ok' : v.status || 'ok'),
      ms: end && at ? end - at : 0,
      result: String(v.result || v.error || ''),
      calls: [],
    }
  })
}

// ── the context window, part by part (a guide from text sizes, as the old details panel gave) ─────────────────────────────────────
const TOKENS_PER_CHAR = 0.27
// measured on the harness (1.6k characters of preamble, 5.1k of tool definitions): what every request carries before your words
const PROMPT_TOKENS = 430
const TOOLS_TOKENS = 1380
const PART_COLORS = ['#3b82f6', '#f97316', '#14b8a6', '#a78bfa', '#9ca3af']

/** `msgs` are the chat's messages, `servers` the connected connectors, `win` the model's window in tokens. */
/** `fixed`: the measured size, in tokens, of the system prompt and the tool definitions (from what was really sent); the estimates stand in until a reply has gone out. */
export function contextParts(msgs, servers, win, real = 0, fixed = {}) {
  let msg = 0
  let tool = 0
  for (const m of msgs || []) {
    msg += String(m.t || '').length
    for (const r of m.tools || []) tool += JSON.stringify(r.args || {}).length + String(r.result || '').length
  }
  const mcp = (servers || []).reduce(
    (t, sv) => t + (sv.tools || []).reduce((n, x) => n + String(x.description || x.name || '').length, 0),
    0,
  )
  const counts = [
    msg * TOKENS_PER_CHAR,
    tool * TOKENS_PER_CHAR,
    mcp * TOKENS_PER_CHAR,
    fixed.tools ?? TOOLS_TOKENS,
    fixed.prompt ?? PROMPT_TOKENS,
  ].map(Math.round)
  const names = ['Messages', 'Tool results', 'Connector tools', 'System tools', 'System prompt']
  let used = counts.reduce((a, b) => a + b, 0)
  if (real > 0) {
    // the provider's own count is the total. The fixed parts are measured; what is left is shared between the messages and the tool
    // results by their size, so the rows always add up to what the model really read.
    const fixed = counts[2] + counts[3] + counts[4],
      rest = Math.max(0, real - fixed),
      mt = counts[0] + counts[1] || 1
    counts[0] = Math.round((rest * counts[0]) / mt)
    counts[1] = rest - counts[0]
    used = real
  }
  const w = win > 0 ? win : 128000
  return {
    rows: names.map((name, i) => ({ name, tokens: counts[i], color: PART_COLORS[i] })),
    used,
    win: w,
    free: Math.max(0, w - used),
    pct: Math.min(100, Math.round((used / w) * 100)),
  }
}

/** 6100 -> "6.1k", 128000 -> "128k" */
export const kTokens = (n) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n)

// ── learning: proposals to accept or dismiss, and what Zod has kept ───────────────────────────────────────────────────────────────
/** One row per proposal (a new routine Zod suggests), in the shape the Learning page draws. */

// ── your data: export and clear, from the saved document (the one the server keeps) ───────────────────────────────────────────────
/** The saved document as a download: everything, but never the model key. */
export function exportable(data) {
  const doc = JSON.parse(JSON.stringify(data || {}))
  if (doc.settings) delete doc.settings.llmApiKey
  return { app: 'zod', ...doc }
}

// ── the Zod object: every call the AI can make, who decides, and what each one takes ──────────────────────────────────────────────
/** How the page words a call's risk. */
/** The server says 'off'; the page says 'deny'. '' is "its own rule". */

/** `j` is GET /flow/zod. Returns the call keys (family_name), what is known of each, and the core functions. */

/** What a call takes, as lines for the inspector: "name: type  what it is for". */

// ── updates: what the sidebar's update row says, from the updater's status ───────────────────────────────────────────────────────
const shortError = (e) =>
  String(e || '')
    .replace(/^Failed to fetch update info from .*/i, 'Could not reach the update server.')
    .slice(0, 80)

/** `s` is GET /api/updater/status. kind: ok | update | restart | busy | error | unknown. */
export function updateView(s) {
  const v = s?.current ? `v${s.current}` : ''
  const nv = s?.info?.version ? `v${s.info.version}` : ''
  switch (s?.state) {
    case 'available':
      return { kind: 'update', label: 'Update available', sub: nv, notes: s.info?.notes || '' }
    case 'restart':
      return { kind: 'restart', label: 'Restart to finish updating', sub: nv }
    case 'checking':
      return { kind: 'busy', label: 'Checking for updates…', sub: v }
    case 'downloading':
      return { kind: 'busy', label: 'Downloading the update…', sub: `${Math.round(s.progress || 0)}%` }
    case 'installing':
      return { kind: 'busy', label: 'Installing the update…', sub: nv }
    case 'updated':
      return { kind: 'busy', label: 'Updated, restarting…', sub: nv }
    case 'error':
      return { kind: 'error', label: 'Update failed', sub: shortError(s.error) }
    default:
      return s?.error
        ? { kind: 'unknown', label: 'Could not check for updates', sub: '' }
        : { kind: 'ok', label: 'Up to date', sub: v }
  }
}

// ── activity: what the agent did in this chat, by kind of work (the old details panel's "steps") ─────────────────────────────────
// a tool is known by its name (routine_run) or, in a saved chat, by the label it was shown with (Run_a_script, Plan)
const KINDS = [
  [/^mcp_/, 'Connectors'],
  [/^(files_|look_at_files|read_a_file|write_a_file)/i, 'Files'],
  [/^(script_|plan$|run_a_script|planning)/i, 'Plans'],
  [/^(terminal_|run_a_command)/i, 'Terminal'],
  [
    /^(browser_|open_a_page|read_the_page|find_on_the_page|wait_for_the_page|go_to_a_page|list_browser_tabs|run_code_in_the_page)/i,
    'Browser',
  ],
  [/^(web_|read_a_web_page|read_web_pages|search_the_web)/i, 'Web'],
]
/** The kind of work a tool name stands for. */
function kindOfTool(name) {
  const n = String(name || '')
  for (const [re, label] of KINDS) if (re.test(n)) return label
  const head = n.split('_')[0]
  return head ? head.charAt(0).toUpperCase() + head.slice(1) : 'Tools'
}
/** "850ms", "4.2s", "2m 5s". */
export function fmtMs(ms) {
  const n = Math.round(Number(ms) || 0)
  if (n < 1000) return `${n}ms`
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}s`
  return `${Math.floor(n / 60000)}m ${Math.round((n % 60000) / 1000)}s`
}
/** `msgs` as the page keeps them (each reply has `tools`). Returns { steps, failed, totalMs, rows } with one row per kind, busiest first. */
export function activityFrom(msgs) {
  const by = new Map()
  let steps = 0
  let failed = 0
  let totalMs = 0
  for (const m of msgs || [])
    for (const r of m.tools || []) {
      const kind = kindOfTool(r.args?.tool || r.name)
      const ms = Number(r.durationMs) || (r.endedAt && r.startedAt ? r.endedAt - r.startedAt : 0)
      const bad = r.status === 'error'
      const e = by.get(kind) || { kind, n: 0, failed: 0, ms: [] }
      e.n++
      if (bad) e.failed++
      if (ms) e.ms.push(ms)
      by.set(kind, e)
      steps++
      if (bad) failed++
      totalMs += ms
    }
  const rows = [...by.values()]
    .sort((a, b) => b.n - a.n)
    .map((e) => ({
      kind: e.kind,
      n: e.n,
      failed: e.failed,
      pct: Math.round((e.n / (steps || 1)) * 100),
      avgMs: e.ms.length ? e.ms.reduce((t, x) => t + x, 0) / e.ms.length : 0,
      maxMs: e.ms.length ? Math.max(...e.ms) : 0,
    }))
  return { steps, failed, totalMs, rows }
}

// ── notifications: the bell's list, as the server keeps it ───────────────────────────────────────────────────────────────────────
const LEVEL = { error: 'bad', warning: 'warn', success: 'ok', info: 'info' }
/** `items` is `notifications.items` of the saved document (or of a state_patch). Newest first. */
export function notesFromItems(items) {
  return (Array.isArray(items) ? items : [])
    .filter((n) => n?.id && n.title)
    .map((n) => ({
      id: n.id,
      title: n.title,
      sub: n.body || '',
      level: LEVEL[n.tone] || 'info',
      t: n.at || 0,
      unread: !n.read,
      kind: n.kind || 'toast',
      session: n.sessionId || n.runId || '',
      link: n.link || '',
      ephemeral: n.ephemeral === true,
      approval: n.approvalId || '', // a question waiting for Allow / Deny
    }))
    .sort((a, b) => b.t - a.t)
}

// ── the agent's to-do list for a chat, and what it changed in the work folder ─────────────────────────────────────────────────────────
/** "2 of 5", and the share done for a thin bar. */
export function todoProgress(list) {
  const items = Array.isArray(list) ? list : []
  const done = items.filter((t) => t?.status === 'done' || t?.status === 'completed').length
  return { done, total: items.length, label: `${done} of ${items.length}` }
}
