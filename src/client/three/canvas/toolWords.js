// What a tool call is called in the panel: one short line in plain words ("Cleared the notifications", "Started a chat in ~/Downloads", "Opened github.com"),
// not the tool's name. Pure (no drawing), so it can be tested.
import { decisionHead } from './decisionParse.js'
import { CHANGE_VERB, changeOf } from './fileChanges.js'
import { beforeOf } from './zodChanges.js'

const one = (v) => String(v == null ? '' : v).split('\n')[0]
const cut = (v, n = 90) => {
  const s = one(v).trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
const last = (p) =>
  String(p || '')
    .split('/')
    .filter(Boolean)
    .pop() || String(p || '')
const host = (u) => {
  try {
    return new URL(String(u)).host || cut(u)
  } catch {
    return cut(u)
  }
}
const has = (v) => v != null && v !== '' && v !== 'null'

export const toolTitle = (r) => {
  // a connector's tool is server__tool: "Github: create issue"
  const [server, ...rest] = String(r.doing || r.name || 'Working').split('__')
  const t = (rest.length ? `${server}: ${rest.join(' ')}` : server).replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** What a plan is called in the list: its first comment (the model says what it is for there), else its first line. */
const planTitle = (code) => {
  const lines = String(code || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const c = lines.find((l) => l.startsWith('//'))
  return (c ? c.replace(/^\/\/\s*/, '') : lines[0] || 'plan').slice(0, 120)
}

const isPlan = (r) => {
  const n = String(r.args?.tool || r.name || '').toLowerCase()
  return n === 'routine_run' || n === 'relay_run' || (typeof r.args?.code === 'string' && /\bzod\./.test(r.args.code))
}

/** "appearance  light → dark" (the old value when it is known), or "appearance to dark". */
const change = (key, before, after) =>
  before != null && before !== '' ? `${key}  ${cut(before, 30)} → ${cut(after, 30)}` : `${key} to ${cut(after, 40)}`

const OPS = {
  chat_manage: {
    list: ['Listed the chats'],
    new: [
      'Started a chat',
      (a) => [a.task && `“${cut(a.task, 60)}”`, a.folder && `in ${a.folder}`].filter(Boolean).join(' '),
    ],
    rename: ['Renamed the chat', (a) => `→ “${cut(a.title, 60)}”`],
    move: ['Moved the chat', (a) => `→ ${a.folder || 'no folder'}`],
    compact: ['Compacted the chat'],
    delete: ['Deleted a chat'],
  },
  notifications_manage: {
    list: ['Checked the notifications'],
    read: ['Marked a notification read'],
    readAll: ['Marked all notifications read'],
    dismiss: ['Dismissed a notification'],
    clear: ['Cleared the notifications'],
  },
  zod_settings: {
    get: ['Looked up', (a) => (has(a.key) ? a.key : 'the settings')],
    set: ['Changed', (a, res) => change(a.key, beforeOf('zod_settings', a, res).before, cut(a.value, 40))],
    reset: [
      'Put back to default',
      (a, res) => change(a.key, beforeOf('zod_settings', a, res).before, beforeOf('zod_settings', a, res).after),
    ],
  },
  connectors_manage: {
    list: ['Checked the connected apps'],
    connect: ['Connected', (a) => a.id || a.name],
    disconnect: ['Disconnected', (a) => a.id || a.name],
  },
  update_manage: { status: ['Checked the version'], check: ['Checked for updates'], apply: ['Installed the update'] },
  library_manage: {
    list: ['Listed skills and agents'],
    get: ['Read', (a) => a.name],
    save: ['Saved', (a) => a.name],
    remove: ['Removed', (a) => a.name],
  },
  wallpaper_manage: { list: ['Looked for wallpapers', (a) => a.query], set: ['Changed the wallpaper'] },
}
/** One step of a batch or script, as [verb, subject] ("Opened", "google.com"); the step names its tool without the prefix (open, click, wait, list_tabs). */
const ALIAS = {
  list_tabs: 'tabs',
  tabs: 'tabs',
  navigate: 'navigate',
  open: 'open',
  screenshot: 'screenshot',
  snapshot: 'snapshot',
}
export function subStepWords(batch, step, resOp = '') {
  const prefix = batch === 'computer_batch' ? 'computer' : 'browser',
    raw = String(resOp || step?.op || step?.name || ''),
    tool = /^(browser|computer)_/.test(raw) ? raw : `${prefix}_${ALIAS[raw] || raw}`,
    own = ownWords(tool, step && typeof step === 'object' ? step : {})
  if (own) return own
  const h = raw.replace(/^(browser|computer)_/, '').replace(/_/g, ' ')
  return [h ? h.charAt(0).toUpperCase() + h.slice(1) : 'A step', '']
}
export const BATCH = /^(browser_batch|computer_batch|run_script)$/
/** A batch's line: its one step in words, or "Ran 3 browser steps" with the steps as a trail ("Opened google.com › Waited 3s › Took a screenshot"). */
function batchWords(n, a) {
  const steps = Array.isArray(a.steps) ? a.steps : [],
    words = steps.map((x) => subStepWords(n, x))
  if (words.length === 1) return { verb: words[0][0], subj: words[0][1] }
  const kind = n === 'computer_batch' ? 'screen steps' : 'browser steps'
  return {
    verb: n === 'run_script' ? 'Ran a script' : `Ran ${words.length || ''} ${kind}`.replace('  ', ' '),
    subj: words.map(([v, o]) => `${v} ${o}`.trim()).join(' › '),
  }
}
const FIXED = {
  tools_search: ['Looked for a tool', (a) => cut(a.query)],
  zod_open: ['Opened', (a) => a.page || a.chat || (has(a.search) ? `search “${cut(a.search, 40)}”` : 'the window')],
  zod_status: ['Checked how Zod stands', (a) => (a.part && a.part !== 'all' ? a.part : '')],
  models_list: ['Listed the models', (a) => a.query],
  memory_remember: ['Kept a note', (a) => a.name],
  memory_recall: ['Looked at the notes', (a) => a.query],
  memory_forget: ['Forgot a note', (a) => a.name],
  chats_search: ['Searched the chats for', (a) => cut(a.query)],
  theme_make: ['Made a theme', (a) => a.phrase],
  llm_write: ['Wrote the text', (a) => a.style],
  browser_snapshot: ['Read the page'],
  browser_screenshot: ['Took a screenshot'],
  computer_screenshot: ['Looked at the screen'],
  browser_tabs: ['Listed the tabs'],
  browser_status: ['Checked the browser'],
  browser_eval: ['Ran a script on the page'],
  browser_click: ['Clicked', (a) => cut(a.target || a.ref || a.selector)],
  browser_type: ['Typed', (a) => cut(a.text)],
  browser_fill: ['Filled in', (a) => cut(a.target || a.text)],
  browser_wait: ['Waited', (a) => (a.timeoutSec ? `${a.timeoutSec}s` : '')],
  browser_wait_for: ['Waited for', (a) => cut(a.text || a.selector || 'the page')],
  browser_navigate: ['Went to', (a) => host(a.url)],
  browser_open: ['Opened', (a) => host(a.url)],
  computer_click: ['Clicked on the screen', (a) => cut(a.name)],
  computer_type: ['Typed on the screen', (a) => cut(a.text)],
  computer_key: ['Pressed', (a) => cut(a.text || a.key)],
  fs_list: ['Listed', (a) => a.path || 'the folder'],
  fs_stat: ['Looked at', (a) => last(a.path)],
  fs_mkdir: ['Made the folder', (a) => last(a.path)],
  fs_move: ['Moved', (a) => last(a.from)],
  fs_delete: ['Deleted', (a) => last(a.path)],
}

/** [verb, subject] for one of Zod's own tools or a browser, screen or file tool; null when it is none of those (a connector, a plan, a command: the general rules say it). */
export function ownWords(name, a, res = '') {
  const op = OPS[name]
  if (op) {
    const e = op[String(a.op || (name === 'zod_settings' ? 'get' : 'list'))]
    return e ? [e[0], e[1] ? cut(e[1](a, res) || '', 120) : ''] : null
  }
  const f = FIXED[name]
  return f ? [f[0], f[1] ? cut(f[1](a, res) || '') : ''] : null
}

/** The words of one row: its verb and subject, whether the subject is code, its kind and, for a file written or edited, how many lines it gained and lost.
 * @returns {{ verb: string, subj: string, mono: boolean, kind: string, stat?: { add: number, del: number }, src?: string, local?: boolean }} */
export function toolVerb(r) {
  const n = String(r.args?.tool || r.name || '').toLowerCase(),
    a = r.args && typeof r.args === 'object' ? r.args : {}
  if (n === 'decision') return { ...decisionHead(a), mono: false, kind: 'decision' } // a step of Zod's own, not a tool call
  if (isPlan(r)) return { verb: 'Plan', subj: planTitle(a.code), mono: false, kind: 'plan' }
  if (BATCH.test(n)) return { ...batchWords(n, a), mono: false, kind: 'tool' }
  const ch = changeOf(r) // a file written or edited: its name and how many lines (+12 −3)
  if (ch && ['created', 'wrote', 'edited'].includes(ch.status))
    return {
      verb: CHANGE_VERB[ch.status],
      subj: last(ch.path),
      mono: true,
      kind: 'edit',
      stat: { add: ch.add, del: ch.del },
    }
  const own = ownWords(n, a, r.result)
  if (own) return { verb: own[0], subj: own[1], mono: false, kind: 'tool' }
  if (/(^|_)(terminal|run_command|bash|shell|exec)/.test(n) || a.command || a.cmd)
    return { verb: 'Ran', subj: one(a.command || a.cmd || a.script || toolTitle(r)), mono: true, kind: 'command' }
  if (/(^|_)(read|view|cat)(_|$)/.test(n) && (a.path || a.file))
    return { verb: 'Read', subj: last(a.path || a.file), mono: true, kind: 'file' }
  if (/(write|edit|patch|replace|append)/.test(n) && (a.path || a.file))
    return { verb: 'Edited', subj: last(a.path || a.file), mono: true, kind: 'edit' }
  if (/search/.test(n) && (a.query || a.q))
    return { verb: 'Searched', subj: one(a.query || a.q), mono: false, kind: 'search' }
  if (/(fetch|browser|navigate|open_url)/.test(n) && (a.url || a.href))
    return { verb: 'Fetched', subj: one(a.url || a.href), mono: true, kind: 'page' }
  return { verb: 'Used', subj: toolTitle(r), mono: false, kind: 'tool' }
}

const KIND_WORD = {
  decision: ['made a decision', 'made {n} decisions'],
  plan: ['ran a plan', 'ran {n} plans'],
  command: ['ran a command', 'ran {n} commands'],
  file: ['read a file', 'read {n} files'],
  edit: ['edited a file', 'edited {n} files'],
  search: ['searched the web', 'searched the web {n} times'],
  page: ['fetched a page', 'fetched {n} pages'],
  tool: ['used a tool', 'used {n} tools'],
}

/** "Ran a command, read 2 files": the calls first, then the decisions behind them. */
export function toolSummary(list) {
  const by = new Map()
  for (const r of list) by.set(toolVerb(r).kind, (by.get(toolVerb(r).kind) || 0) + 1)
  const order = [...by].sort(([a], [b]) => Number(a === 'decision') - Number(b === 'decision'))
  const t = order.map(([k, n]) => (n === 1 ? KIND_WORD[k][0] : KIND_WORD[k][1].replace('{n}', n))).join(', ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** How many of the rows are calls (the rest are Zod's own decisions between them). */
export const callCount = (list) => list.filter((r) => toolVerb(r).kind !== 'decision').length

/**
 * The one quiet line of a reply's tool area while it is folded, in plain words: "Used 3 tools · 2.4 s", or for a single call its own sentence ("Cleared the notifications · 0.4 s"),
 * or for the same call again and again "Listed the chats ×3". The decisions behind the calls are not counted here: they are inside, under "How it was decided".
 * @param {any[]} list the rows
 * @param {{ bad?: number, ms?: number, fmt?: (ms: number) => string }} o how many failed, how long it all took, how to write a time
 */
export function toolHeadline(list, o = {}) {
  const { main, bad, time } = headlineParts(list, o)
  return [main, bad, time].filter(Boolean).join('  ·  ')
}

/** The same line in its parts, so each can have its own colour and a long command gives way to them: { main, bad: "1 failed" or '', time }. */
export function headlineParts(list, { bad = 0, ms = 0, fmt = (n) => `${n} ms` } = {}) {
  const calls = list.filter((r) => toolVerb(r).kind !== 'decision')
  let main
  if (!calls.length) main = 'Decided how to answer'
  else {
    const words = calls.map((r) => {
      const v = toolVerb(r)
      return `${v.verb} ${v.subj}`.trim()
    })
    const verbs = new Set(calls.map((r) => toolVerb(r).verb))
    main =
      calls.length === 1
        ? words[0]
        : verbs.size === 1
          ? `${[...verbs][0]}${new Set(calls.map((r) => toolVerb(r).subj)).size === 1 && toolVerb(calls[0]).subj ? ` ${toolVerb(calls[0]).subj}` : ''} ×${calls.length}`
          : calls.every((r) => toolVerb(r).kind === 'command')
            ? `Ran ${calls.length} commands`
            : `Used ${calls.length} tools`
  }
  // one call that failed is just "failed"; of several it says how many
  return { main, bad: bad ? (calls.length === 1 ? 'failed' : `${bad} failed`) : '', time: ms ? fmt(ms) : '' }
}
