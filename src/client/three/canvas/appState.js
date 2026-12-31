import { serverSettings } from '../zodLive.js'
import { notReply } from './attached.js'
import { DATA } from './hitRegions.js'
import { store } from './renderCore.js'
import { G, V } from './shared.js'

/* ---------- state ---------- */
/** The chats the server is answering right now (run_state events, and /api/running when the window opens or the stream comes back). */
export const RUNNING = new Set()

export const st = {
  rip: [],
  cpW: 0,
  cpHide: false,
  rpMini: false,
  mq: '',
  sidebar: true,
  tab: 0,
  sel: 'c0',
  view: 'Home',
  hover: null,
  kb: 'input', // the message box has the keyboard from the start
  caret: true,
  mouse: [0, 0],
  gfold: [false, false],
  projects: store.get('projects', []) || [],
  projOf: store.get('projOf', {}) || {},
  shortcuts: [], // the shortcuts added to the window (workspace/shortcuts.json)
  proj: '',
  fold: {},
  smore: {}, // how many more chats each folder shows after its Load more row (keyed by folder)
  fmore: 0, // how many more folders the sidebar shows after its Load more row
  sideSc: 0,
  chatSc: Infinity,
  chatFollow: 0, // where the view rests while following (the middle of the stream while an answer comes, else the bottom)
  seenApproval: null, // the approval card already scrolled into view
  sideMax: 0,
  chatMax: 0,
  pageSc: 0,
  pageMax: 0,
  rightSc: 0,
  rightMax: 0,
  search: '',
  searching: false,
  input: '',
  msgs: {},
  ren: null,
  menu: null,
  pick: null,
  stepOpen: {}, // which replies have their tool list open (kept apart from the messages, which are rebuilt)
  toolOpen: {}, // and which of their calls are open
  toast: null,
  toastAct: null,
  hide: {},
  model: 'Sonnet 5.5',
  effort: 'Medium',
  mode: 'Auto',
  fbDone: false,
  saved: false,
  remote: false,
  pr: false,
  rec: false,
  ctx: { mcp: false, mem: false },
  conn: {},
  moreConn: false,
  n: 0,
  dirty: true,
  sbDock: undefined,
  rpDock: undefined,
  sbW: store.get('sbW', 420),
  chatW: 767,
  rpW: store.get('rpW', 317),
  drag: null,
  dragConv: null,
  settings: Object.assign(
    {
      theme: 'dark',
      morph: false, // the pet is off unless turned on in Settings
      sound: true,
    },
    store.get('settings', {}),
  ),
  modal: null,
  pal: '',
  palSel: 0,
  att: [],
  busy: false,
  stream: null,
  artFilter: 'All',
  plugFilter: 'All',
  installed: {},
  openFiles: {},
  openChanges: {},
  fps: 60,
  hist2: [],
}

// there is no side panel any more: every panel is an answer in the chat (chatPanels.js), so "the right panel is open" is never true
// the sidebar has two states, fully open or fully closed: there is no narrow icon rail. Its state is not kept: a page that is opened or refreshed always starts with it open (UI_KEYS leaves it out)
Object.defineProperty(st, 'sbMini', { get: () => false, set() {}, enumerable: true })
Object.defineProperty(st, 'right', { get: () => false, set() {}, enumerable: true })

DATA.plugins.forEach((p) => {
  if (p.installed) st.installed[p.id] = true
})

export const dirty = () => {
  st.dirty = true
}

/* ---------- navigation: one history of where the person has been ----------
   Every page change (however it was made) is noticed once per frame and remembered, so Close, Back, Esc, Alt+Left, the mouse back button
   and the browser's own back button all return to the page the person actually came from, not always to chat or to Home. */
const NAV = { stack: [], last: null, skip: false, mute: false }

const navSnap = () => ({ view: st.view, sel: st.sel })

const navSame = (a, b) => a.view === b.view && (a.view !== 'chat' || a.sel === b.sel)

const navGone = (o) => o.view === 'chat' && !conv(o.sel)

export function navSync() {
  const now = navSnap()
  G.reportUi?.()
  if (!NAV.last) {
    NAV.last = now
    try {
      history.replaceState({ zn: 0 }, '')
    } catch (_e) {
      /* no history here */
    }
    return
  }
  if (navSame(NAV.last, now)) {
    NAV.last = now
    return
  }
  if (NAV.skip) NAV.skip = false
  else {
    NAV.stack.push(NAV.last)
    if (NAV.stack.length > 60) NAV.stack.shift()
    try {
      history.pushState({ zn: NAV.stack.length }, '')
    } catch (_e) {
      /* no history here */
    }
  }
  NAV.last = now
}

/** Go back one page. Returns false when there is nowhere to go back to. */
export function navBack(fromBrowser) {
  navSync()
  const cur = navSnap()
  let to = null
  while (NAV.stack.length && !to) {
    const o = NAV.stack.pop()
    if (!navSame(o, cur) && !navGone(o)) to = o
  }
  if (!to) {
    if (G.isFull()) {
      st.view = 'chat'
      st.menu = null
      clearModal()
      dirty()
      return true
    }
    return false
  }
  st.view = to.view
  st.sel = to.sel
  st.pageSc = 0
  st.menu = null
  clearModal()
  if (to.view === 'chat') {
    st.chatSc = Infinity
    st.stick = true
  }
  NAV.last = navSnap()
  NAV.skip = false
  if (!fromBrowser) {
    NAV.mute = true
    try {
      history.back()
    } catch (_e) {
      NAV.mute = false
    }
  }
  dirty()
  return true
}

addEventListener('popstate', (/** @type {PopStateEvent} */ e) => {
  if (NAV.mute) {
    NAV.mute = false
    return
  }
  const n = e.state && typeof e.state.zn === 'number' ? e.state.zn : 0
  if (n < NAV.stack.length) {
    while (NAV.stack.length > n + 1) NAV.stack.pop()
    navBack(true)
  } else {
    try {
      history.pushState({ zn: NAV.stack.length }, '')
    } catch (_er) {
      /* no history here */
    }
  }
})

export const H_ = (id) => st.hover === id

/* ---------- projects: folders you work in, each with its own chats ----------
   A project is a folder on this computer. Chats started inside it belong to it, opening one of its chats points Zod at that folder,
   and the sidebar groups them under the folder's name. Chats outside any project stay under "Chats". */
const projBase = (f) => String(f).split(/[\\/]/).filter(Boolean).pop() || String(f)

// the projects the person made, and the ones the chats name themselves (the work folder a chat started in)
export const projectsAll = () => {
  const seen = new Set(st.projects.map((p) => p.name))
  const auto = []
  for (const c of V.convs)
    if (c.project && !seen.has(c.project)) {
      seen.add(c.project)
      auto.push({ id: `a:${c.project}`, name: c.project, folder: c.folder || '', auto: true })
    }
  return [...st.projects, ...auto]
}

export const projById = (id) => projectsAll().find((x) => x.id === id)

/** What st.projOf holds for a chat that was told to work in no folder (nothing there means it was never said). */
export const NO_FOLDER = '-'
const saidNoFolder = (c) => !!c && (st.projOf[c.id] || (c.parent && st.projOf[c.parent])) === NO_FOLDER

export const projOfConv = (c) =>
  (c &&
    !saidNoFolder(c) &&
    (st.projOf[c.id] ||
      (c.fresh && (st.proj || folderProjectId())) || // a new chat nothing was sent to yet sits in the folder that is chosen
      (c.parent && st.projOf[c.parent]) ||
      (c.project && (st.projects.find((p) => p.name === c.project)?.id || `a:${c.project}`)))) ||
  ''

const wfTrim = () =>
  String(st.settings.workFolder || '')
    .trim()
    .replace(/[\\/]+$/, '')
/** The id of the project of the folder chosen in Settings (found by path or name, auto ones too), or ''. Changes nothing. */
const folderProjectId = (given) => {
  const wf = given ?? wfTrim()
  return (
    (wf &&
      projectsAll().find((p) => (p.folder && p.folder.replace(/[\\/]+$/, '') === wf) || p.name === projBase(wf))?.id) ||
    ''
  )
}

/** The same, and a project is made when the folder has none yet. '' with no folder chosen. */
export function folderProject(folder) {
  const wf = folder == null ? wfTrim() : String(folder).replace(/[\\/]+$/, '')
  if (!wf) return ''
  const found = folderProjectId(wf)
  if (found) return found
  const p = { id: `p${Date.now().toString(36)}`, name: projBase(wf), folder: wf }
  st.projects.push(p)
  return p.id
}

/** The folder a chat works in: none when it was told so, else its project's folder, else the one chosen in Settings. */
export const folderNow = (id = st.sel) =>
  saidNoFolder(conv(id)) ? '' : projById(projOfConv(conv(id)) || st.proj)?.folder || st.settings.workFolder || ''

export function projUse(p) {
  st.proj = p ? p.id : ''
  if (p) {
    if (p.folder) st.settings.workFolder = p.folder // a project known only by its name (an older chat) keeps the folder that is set
    st.gfold[`p:${p.id}`] = false
  }
}

/** Work in this folder (null: in none), from here on: the open chat moves with it, and new chats start there. */
export function projHere(p) {
  projUse(p)
  if (!p) st.settings.workFolder = ''
  const c = conv(st.sel)
  if (c) projMove(c, p)
  else V.persist()
  dirty()
}

export function projAdd(folder, quiet) {
  folder = String(folder || '')
    .trim()
    .replace(/[\\/]+$/, '')
  if (!folder) {
    G.toast('Type the path of a folder')
    return null
  }
  let p = st.projects.find((x) => x.folder === folder)
  if (!p) {
    p = { id: `p${Date.now().toString(36)}`, name: projBase(folder), folder }
    st.projects.push(p)
  }
  projHere(p)
  if (!quiet) G.toast(`Folder: ${p.name}`)
  return p
}

export function projRemove(p) {
  st.projects = st.projects.filter((x) => x !== p)
  Object.keys(st.projOf).forEach((k) => {
    if (st.projOf[k] === p.id) delete st.projOf[k]
  })
  if (st.proj === p.id) projUse(null)
  V.persist()
  G.toast(`Removed ${p.name}. Its chats are under Chats now.`)
  dirty()
}

export function projMove(c, p) {
  if (p) st.projOf[c.id] = p.id
  else st.projOf[c.id] = NO_FOLDER
  V.persist()
  dirty()
}

/* the layout the person left: every panel's width, what is collapsed or open, which tab and which folds. Saved as soon as any of it changes and put back on the next start. The page and the chat are not: a refresh opens Home (a new chat). */
const UI_KEYS = ['sbW', 'chatW', 'rpW', 'cpW', 'cpHide', 'sbMini', 'rpMini', 'right', 'tab', 'gfold', 'fold', 'navOpen']
{
  const saved = store.get('ui', null)
  if (saved && typeof saved === 'object') for (const k of UI_KEYS) if (k in saved) st[k] = saved[k]
  if (!(st.tab >= 0 && st.tab <= 1)) st.tab = 0 // the tabs are Context and Notifications (older layouts had Terminal and Files tabs)
}

let lastUi = JSON.stringify(UI_KEYS.map((k) => st[k]))

/** Called on every redraw: saves the layout the moment any part of it has changed (no timer). */
export function saveLayout() {
  const now = JSON.stringify(UI_KEYS.map((k) => st[k]))
  if (now === lastUi) return
  lastUi = now
  store.set('ui', Object.fromEntries(UI_KEYS.map((k) => [k, st[k]])))
}

/** Moving around the app closes a dialog, but not a side panel: a panel stays open until it is closed. */
function clearModal() {
  if (!['settings', 'page', 'search'].includes(st.modal?.type)) st.modal = null
}

let saveT

V.persist = function persist() {
  // the waiting messages are written at once, not after the short save wait: a refresh right after queueing must not lose them
  store.set('queues', st.queues || {})
  clearTimeout(saveT)
  saveT = setTimeout(() => {
    store.set('sbW', st.sbW)
    store.set('rpW', st.rpW)
    store.set(
      'settings',
      G.LIVE
        ? Object.fromEntries(Object.entries(st.settings).filter(([k]) => !(k in serverSettings(st.settings))))
        : st.settings,
    )
    void G.liveSyncSettings()
    G.liveSyncProjects?.()
    if (G.LIVE && st.settings.llmApiKey !== undefined) store.set('llmKey', st.settings.llmApiKey) // the key is also kept in this browser, as asked
    if (!G.LIVE) {
      // the demo keeps its own chats in the browser; the real app does not: its chats are files, read again each time
      store.set('convs', V.convs)
      store.set('msgs', st.msgs)
    }
    store.set('queues', st.queues || {})
    store.set('bs', st.bs)
    store.set('projects', st.projects)
    store.set('projOf', st.projOf)
  }, 700)
}

V.convs = store.get('convs', null) || DATA.convs.map((c) => ({ ...c }))

st.msgs = store.get('msgs', {})

st.queues = store.get('queues', {}) // waiting messages, per chat: only that chat's panel shows them

Object.values(st.msgs).forEach((l) => {
  Array.isArray(l) &&
    l.forEach((m) => {
      if (m) m.thinking = false
    })
})

export const conv = (id) => V.convs.find((c) => c.id === id)

export function msgsOf(id) {
  if (!st.msgs[id]) st.msgs[id] = []
  return st.msgs[id]
}

/* ---------- actions ---------- */
export function select(id) {
  if (id !== st.sel) st.att = notReply(st.att) // a reply is to a message of the chat it was started in
  st.sel = id
  st.busy = RUNNING.has(id) // the meter is the server's word for this chat, not what the last one was doing
  st.view = 'chat'
  if (st.rpDock) {
    st.right = true // every chat opens with its Context panel
    st.rpMini = false
    st.tab = 0
  }
  st.chatSc = Infinity
  st.menu = null
  clearModal()
  if (st.sbDock === false) st.sidebar = false // an overlay closes when a chat is chosen (before the layout has decided, nothing is closed)
  st.kb = 'input' // opening a chat puts the cursor in its message box
  G.focusSink?.()
  {
    const pj = projById(projOfConv(conv(id)))
    if (pj) {
      if (st.proj !== pj.id) {
        projUse(pj)
        V.persist()
      }
    } else projUse(null)
  }
  dirty()
}

/* ---- emoji, mentions, reactions ---- */

Object.assign(G, { dirty, st })
Object.assign(G, { projAddFolder: projAdd, projUse })
