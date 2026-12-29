// What a tool call is called in the panel: one short line in plain words ("Cleared the notifications", "Started a chat in ~/Downloads", "Opened github.com"),
// not the tool's name. Pure (no drawing), so it can be tested.
import { decisionHead } from './decisionParse.js'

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
  return n === 'routine_run' || (typeof r.args?.code === 'string' && /\bzod\./.test(r.args.code))
}

const OPS = {
  chat_manage: {
    list: ['Listed the chats'],
    new: [
      'Started a chat',
      (a) => [a.task && `“${cut(a.task, 60)}”`, a.folder && `in ${a.folder}`].filter(Boolean).join(' '),
    ],
    rename: ['Renamed the chat', (a) => cut(a.title)],
    move: ['Moved the chat to', (a) => a.folder || 'no folder'],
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
    set: ['Changed', (a) => `${a.key} to ${cut(a.value, 40)}`],
    reset: ['Put back to default', (a) => a.key],
  },
  connectors_manage: {
    list: ['Checked the connectors'],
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
/** The steps of a batch or script, as words: "list tabs, wait". */
const stepsOf = (a) => {
  const ops = [
    ...new Set(
      (Array.isArray(a.steps) ? a.steps : [])
        .map((x) => String(x?.op || x?.name || '').replace(/_/g, ' '))
        .filter(Boolean),
    ),
  ].slice(0, 4)
  return ops.length ? `(${ops.join(', ')})` : ''
}
const FIXED = {
  browser_batch: ['Ran browser steps', stepsOf],
  computer_batch: ['Ran screen steps', stepsOf],
  run_script: ['Ran a script', stepsOf],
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
export function ownWords(name, a) {
  const op = OPS[name]
  if (op) {
    const e = op[String(a.op || (name === 'zod_settings' ? 'get' : 'list'))]
    return e ? [e[0], e[1] ? cut(e[1](a) || '') : ''] : null
  }
  const f = FIXED[name]
  return f ? [f[0], f[1] ? cut(f[1](a) || '') : ''] : null
}

export function toolVerb(r) {
  const n = String(r.args?.tool || r.name || '').toLowerCase(),
    a = r.args && typeof r.args === 'object' ? r.args : {}
  if (n === 'decision') return { ...decisionHead(a), mono: false, kind: 'decision' } // a step of Zod's own, not a tool call
  if (isPlan(r)) return { verb: 'Plan', subj: planTitle(a.code), mono: false, kind: 'plan' }
  const own = ownWords(n, a)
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
export function toolHeadline(list, { bad = 0, ms = 0, fmt = (n) => `${n} ms` } = {}) {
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
          ? `${[...verbs][0]} ×${calls.length}`
          : `Used ${calls.length} tools`
  }
  return `${main}${bad ? `  ·  ${bad} failed` : ''}${ms ? `  ·  ${fmt(ms)}` : ''}`
}
