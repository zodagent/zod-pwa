import { onChatEvent, onChatReopen } from '../../runtime/chat-client.js'
import {
  applyEvent,
  chatsFromState,
  createLive,
  notesFromItems,
  routinesFromList,
  runsFromHistory,
  serverSettings,
} from '../zodLive.js'
import {
  conv,
  dirty,
  folderNow,
  folderProject,
  msgsOf,
  projMove,
  projOfConv,
  projRemove,
  projUse,
  select,
  st,
} from './appState.js'
import { chimeForNew } from './chime.js'
import { noteCopied } from './copyFeedback.js'
import { recentAnchor } from './drawPrimitives.js'
import { forBell } from './feedback.js'
import { DATA } from './hitRegions.js'
import { hydrateLive } from './hydrate.js'
import { loadProjects } from './projectsFile.js'
import { queueOf, queueShift } from './queue.js'
import { every } from './renderCore.js'
import { runState } from './runState.js'
import { sync, takeServerSettings } from './settingsSync.js'
import { G, V } from './shared.js'
export function startChat() {
  const id = `${V.PANEL ? 'panel-' : 'n'}${Date.now().toString(36)}`
  V.convs.splice(
    Math.max(
      0,
      V.convs.findIndex((c) => c.g === 1),
    ),
    0,
    { id, title: 'New chat', g: 1, fresh: true },
  )
  // a new chat starts in the folder that is selected: the one in use, else the project of the folder chosen in Settings
  const into = st.proj || folderProject()
  if (into) st.projOf[id] = into
  st.searching = false
  st.search = ''
  st.sideSc = 0
  select(id)
  st.kb = 'input'
  G.focusSink()
  V.persist()
}

const fbKind = (m) =>
  /fail|error|denied|blocked|cannot|can't|not available|invalid|refus|couldn/i.test(m)
    ? 'danger'
    : /warn|untrusted|careful|permanent|sure/i.test(m)
      ? 'warning'
      : /cop|add|saved|done|approv|allow|switch|link|enabl|clear|creat|renam|pin|sent|pair|start|stop|restor|reset|updat|chang|model|effort|mode|theme|wallpaper|install|connect|turned|exported|loaded|ready/i.test(
            m,
          )
        ? 'success'
        : 'info'

/** No banners: a notice is a notification (the bell) or a line in the chat, whatever its kind, and nothing is drawn over the screen for it. The one thing still shown is a message with a button (Undo): the button has nowhere else to live. */
export function toast(msg, act, kind, opts = {}) {
  const k = kind || fbKind(msg)
  G.say?.(msg, `toast:${msg}`, true, k) // every notice is a notification now (chatSay.js); a toast with a button still shows
  if (!act) return // filed in the bell or the chat by say(); no banner over the screen
  st.toast = null
  st.toastAct = null
  st.fb = {
    msg,
    act: act || null,
    kind: k,
    dur: opts.dur || 0,
    t0: performance.now(),
    an: recentAnchor(V.W / 2, V.H, 1e9, 4000) || [V.W / 2 - 14, V.H - 96, 28, 12],
  }
  dirty()
}

export function openMenu(x, y, items, card, anchor0) {
  if (!card && G.chatMenu) return G.chatMenu(items) // a menu is an answer in the chat, each choice a row to press
  st.menu = { x, y, items, card, q: '', anchor0 }
  if (items.length > 8) {
    st.kb = 'field'
    st.field = { obj: st.menu, key: 'q' }
    G.focusSink()
  }
  dirty()
}

export function projMenu(pj, x, y) {
  openMenu(x, y, [
    {
      label: 'New chat here',
      ic: 'plus',
      fn: () => {
        projUse(pj)
        startChat()
      },
    },
    {
      label: 'Work in this folder',
      ic: 'folder',
      fn: () => {
        projUse(pj)
        V.persist()
        toast(`Working in ${pj.folder}`)
      },
    },
    { label: 'Remove folder', ic: 'trash', danger: true, fn: () => projRemove(pj) },
  ])
}

export function convMenu(id, x, y) {
  const c = conv(id)
  if (!c) return
  openMenu(x, y, [
    {
      label: c.pin ? 'Unpin' : 'Pin to top',
      ic: 'pin',
      fn: () => {
        c.pin = !c.pin
        V.persist()
      },
    },
    {
      label: 'Ask Zod to summarize',
      fn: () => G.askZodIn(id, 'Summarize this chat in a few lines: what we decided and what is left to do.'),
    },
    {
      label: 'Rename',
      ic: 'pencil',
      fn: () => {
        st.ren = { id, text: c.title }
        st.kb = 'rename'
        G.focusSink()
      },
    },
    {
      label: 'Duplicate',
      ic: 'copy',
      fn: () => {
        const n = { ...c, id: `d${Date.now().toString(36)}`, title: `${c.title} (copy)`, pin: false }
        V.convs.splice(V.convs.indexOf(c) + 1, 0, n)
        st.msgs[n.id] = (st.msgs[id] || []).map((m) => ({ ...m }))
        V.persist()
        toast('Duplicated')
      },
    },
    ...st.projects
      .filter((q) => projOfConv(c) !== q.id)
      .map((q) => ({ label: `Move to ${q.name}`, ic: 'folder', fn: () => projMove(c, q) })),
    ...(projOfConv(c) ? [{ label: 'Remove from project', ic: 'folder', fn: () => projMove(c, null) }] : []),
    { label: 'Archive', ic: 'folder', fn: () => removeConv(id, 'Archived') },
    { label: 'Delete', ic: 'trash', danger: true, fn: () => removeConv(id, 'Deleted') },
  ])
}

function removeConv(id, word) {
  const idx = V.convs.findIndex((c) => c.id === id),
    c = V.convs[idx]
  if (!c) return
  const kids = V.convs.filter((k) => k.parent === id),
    all = [c, ...kids]
  V.convs = V.convs.filter((k) => !all.includes(k))
  if (LIVE && serverChatIds.has(id)) LIVE.chatOp('delete', id).catch(() => {})
  if (st.sel === id || kids.some((k) => k.id === st.sel))
    select((V.convs.find((k) => k.g === 1) || V.convs[0] || { id: 'c0' }).id, false)
  V.persist()
  toast(`${word} “${c.title.length > 26 ? `${c.title.slice(0, 26)}…` : c.title}”`, () => {
    V.convs.splice(Math.min(idx, V.convs.length), 0, ...all)
    V.persist()
    dirty()
  })
}

export function copyText(t) {
  try {
    const by = V.lastPress // the control that was pressed
    navigator.clipboard.writeText(t).then(
      () => {
        noteCopied(by)
        toast('Copied')
      },
      () => toast('Copy blocked by the browser'),
    )
  } catch (_e) {
    toast('Copy not available')
  }
}

export function setTab(i) {
  // there is no side panel: each of these (0 Context, 1 Notifications, 2 Settings, 3 Wallpapers, 4 Keyboard shortcuts, 5 Updates) is an answer in the chat
  G.chatPanel(Math.min(Math.max(0, i), 5))
}

export function setSidebar(v) {
  st.sidebar = v
  if (v && !st.sbDock) st.right = false
  dirty()
}

export function setRight(v) {
  if (v) G.chatPanel('context') // the details panel is gone: asking for it shows the context in the chat
  dirty()
}

export function toggleTheme(to) {
  if (!to && st.settings.cTheme && st.settings.cTheme !== 'zod') st.settings.cTheme = 'zod'
  st.settings.theme = to || (V.THEME === 'dark' ? 'light' : 'dark')
  V.persist()
  G.applyLook()
}

export const autoTheme = () =>
  window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'

/* ---------- sending + streamed replies ---------- */
export function pickReply(t) {
  const r = DATA.replies.find((x) => x.re.test(t)) || DATA.defaultReplyObj,
    q = t.length > 70 ? `${t.slice(0, 70)}…` : t
  return { text: r.text.replace(/\{text\}/g, q), follow: r.follow || [] }
}

export function stopStream() {
  if (LIVE && st.busy && !st.stream) {
    try {
      void LIVE.stop(st.sel)
    } catch (_e) {}
    LIVE_OPEN.delete(st.sel)
    st.busy = false
    dirty()
  }
  if (st.stream) {
    clearInterval(st.stream.timer)
    clearTimeout(st.stream.t0)
    const m = st.stream.msg
    m.shown = m.t.length
    m.thinking = false
    st.stream = null
    st.busy = false
    V.persist()
    dirty()
  }
}

/* ---------- the real server (zodLive.js): chats are answered by Zod's engine, not by canned text ---------- */
/* the window buttons exist only inside the desktop app, where the native shell answers them */
export const NATIVE = () => !!(window.__electrobunWebviewId && window.zodDesktop?.winMinimize)

const DEMO = new URLSearchParams(location.search).has('demo')

export const LIVE = DEMO
  ? null
  : createLive({ source: (fn) => onChatEvent(({ runId, event }) => fn({ ...event, runId: event.runId ?? runId })) })
const LIVE_OPEN = new Map()

function liveNext(id = st.sel) {
  st.busy = false
  V.persist()
  dirty()
  // only the chat whose reply just ended takes its own next message; the queue is per chat
  if (queueOf(st, id).length) {
    const nx = queueShift(st, id)
    V.persist() // the queue changed (a waiting message left it): written at once
    setTimeout(() => G.send(nx), 350)
  }
}

if (LIVE) {
  LIVE.connect()
  // after the stream was lost and came back, only what the server says is still running stays marked as running: a run that ended while
  // the window was cut off (a restart) never sent its "done", so its spinner and the busy state would stay for good
  const rs = runState({ LIVE, LIVE_OPEN, liveNext, liveHydrate })
  G.runStateMark = rs.markRunning
  onChatReopen(rs.reopen)
  void rs.checkBuild()
  void rs.sync()
  LIVE.onEvent((e) => {
    rs.onEvent(e)
    if (e.kind === 'state_patch' && e.patch) {
      if (e.patch.notifications) {
        const before = st.notes
        const all = notesFromItems(e.patch.notifications.items)
        st.notes = forBell(all)
        chimeForNew(before, st.notes)
        dirty()
      }
      if (e.patch.crons) void liveRoutines()
      if (e.patch.settings) applyServerSettings(e.patch)
      if (e.patch.files && !st.busy && !G.ownWrite?.()) void liveHydrate() // a file changed outside the window (not by it): read the files again
      if (e.patch.chats) G.applyServerChats(e.patch.chats)
    }
    // what the agent asks the window to open: a page, a search, a chat
    if (e.kind === 'ui_command') {
      if (e.action === 'open_page' && e.params?.page) G.goPage(e.params.page)
      else if (e.action === 'open_search') G.openSearch(String(e.params?.q || ''))
      else if (e.action === 'open_run' && e.params?.runId) select(e.params.runId)
      else if (e.action === 'make_theme' && e.params?.phrase) void G.makeTheme(String(e.params.phrase))
      else if (e.action === 'set_wallpaper' && e.params?.url) void G.setWall?.(String(e.params.url), true)
      else if (e.action === 'refresh_chats')
        void G.refreshChats?.() // a chat was made, compacted or changed by the agent
      else if (e.action === 'move_chat' && e.params?.id) {
        if (e.params.folder) st.projOf[e.params.id] = folderProject(e.params.folder)
        else delete st.projOf[e.params.id]
        V.persist()
        dirty()
      }
    }
    if (e.kind === 'ui_command' && e.action === 'todos' && e.runId) {
      G.WS.tt[e.runId] = 0
      void G.liveTodos(e.runId)
    }
    if (e.kind === 'usage' && e.runId && conv(e.runId)) conv(e.runId).ctx = e.used
    if (e.kind === 'error' && e.runId)
      LIVE.noteOp('add', {
        item: {
          kind: 'toast',
          tone: 'error',
          title: `${conv(e.runId)?.title || 'A chat'}: the run failed`,
          body: String(e.text || 'No details were given.').slice(0, 400),
          sessionId: e.runId,
        },
      }).catch(() => {})
    const r = applyEvent(msgsOf(e.runId), LIVE_OPEN, e, st.model)
    const cv = conv(e.runId)
    if (cv && r.changed) {
      cv.ts = Date.now()
      if (r.ended) {
        const i = V.convs.indexOf(cv)
        if (i > 0) {
          const kids = V.convs.filter((k) => k.parent === cv.id) // the sub-chats stay right under their parent
          V.convs = V.convs.filter((k) => k !== cv && k.parent !== cv.id)
          V.convs.unshift(cv, ...kids)
        }
      }
    }
    if (r.changed) {
      if (st.stick) st.chatSc = Infinity
      dirty()
    }
    if (r.ended && e.runId === st.sel) G.maybeAutoCompact?.()
    if (r.ended && e.runId === st.sel) liveNext()
    else if (r.ended) {
      V.persist()
      dirty()
    }
  })
}

export function liveMode(v) {
  st.mode = v
  if (LIVE) {
    st.settings.yolo = v === 'Auto'
    st.settings.planMode = v === 'Plan'
    V.persist()
  }
  dirty()
}

function liveModel() {
  // with OpenRouter's address and no name saved, the model is its free router (what Settings shows and the chat uses)
  const openrouter = !st.settings.llmBaseUrl || /openrouter\.ai/.test(st.settings.llmBaseUrl)
  st.model = st.settings.llmModel || (openrouter ? 'openrouter/free' : 'No model linked')
  DATA.models = [st.model]
}

// the object changed a setting (the agent did, or another window): the canvas takes it in and looks the way it says
function applyServerSettings(patch) {
  takeServerSettings(patch)
  G.syncWall?.()
  liveModel()
  st.mode = st.settings.planMode ? 'Plan' : st.settings.yolo ? 'Auto' : 'Ask' // the mode the agent set shows in the picker too
  V.persist()
  G.applyLook()
  dirty()
}

export const serverChatIds = new Set()

let liveSyncT = /** @type {ReturnType<typeof setTimeout> | 0} */ (0) // the pending retry of the settings sync
async function liveSyncSettings(now) {
  if (!LIVE || !sync.at) return
  liveModel()
  const payload = () => serverSettings(st.settings)
  const cur = JSON.stringify(payload())
  if (cur === sync.at) return
  clearTimeout(liveSyncT)
  const go = async (retry = false) => {
    const before = sync.at
    sync.at = cur
    try {
      await LIVE.saveSettings(payload())
      LIVE.linked().then(
        (m) => {
          st.linked = !!m.ready
          st.keySaved = !!m.hasKey
          dirty()
        },
        () => {},
      )
    } catch (_e) {
      sync.at = before // still unsaved: the next change, or the retry in a few seconds, sends it again (it used to stop saving altogether)
      if (!retry) toast('Zod could not save the setting', null, 'danger')
      liveSyncT = setTimeout(() => go(true), 5000)
    }
  }
  if (now) await go()
  else liveSyncT = setTimeout(go, 600)
}

export async function liveHydrate() {
  try {
    const r = await LIVE.state()
    takeServerSettings({ settings: r?.data?.settings })
    G.syncWall?.()
    G.applyLook()
    liveModel()
    loadProjects(r?.data?.projects) // the projects are a file in the workspace (workspace/projects.json)
    st.shortcuts = r?.data?.shortcuts || [] // the shortcuts added to the window: workspace/shortcuts.json
    const { convs: cs, msgs } = chatsFromState(r?.data, st.settings.llmModel || '')
    liveModel()
    st.mode = st.settings.planMode ? 'Plan' : st.settings.yolo ? 'Auto' : 'Ask'
    LIVE.linked().then(
      (m) => {
        st.linked = !!m.ready
        st.keySaved = !!m.hasKey
        dirty()
      },
      () => {},
    )
    const local = G.localChats(cs)
    V.convs.splice(0, V.convs.length, ...cs)
    st.msgs = hydrateLive(msgs, LIVE_OPEN) // a chat being answered keeps going, and the chat shown opens its Details panel
    G.restoreChats(local)
    G.runStateMark?.() // a refresh mid-run: the server's word on what is running, marked again on these messages
    DATA.groups = ['', 'Chats']
    if (!conv(st.sel)) st.sel = cs[0] ? cs[0].id : ''
    const all = notesFromItems(r?.data?.notifications?.items)
    st.notes = forBell(all)
    DATA.user = { name: st.settings.pfName || 'Main', plan: '' }
    LIVE.updater().then(
      (u) => {
        st.upd = !!(u && (u.state === 'available' || u.state === 'ready' || u.state === 'downloaded'))
        dirty()
      },
      () => {},
    )
    liveRoutines()
    dirty()
  } catch (_e) {
    /* the server is not answering yet: the sample data stays */
  }
}

if (LIVE) void liveHydrate().then(() => G.goHome?.()) // a refresh, or opening the app, always starts on Home: a new chat

export async function liveRoutines() {
  if (!LIVE) return
  try {
    const list = routinesFromList(await LIVE.schedules())
    st.routines = list
    st.rtLoaded = true
    const hist = await Promise.all(
      list
        .filter((r) => r.lastRunAt || r.status === 'running')
        .map((r) =>
          LIVE.history(r.id).then(
            (h) => runsFromHistory(r, h),
            () => [],
          ),
        ),
    )
    st.runs = hist
      .flat()
      .sort((a, b) => b.t - a.t)
      .slice(0, 200)
    st.bgRuns = st.runs.filter((z) => z.status === 'running').length
    dirty()
  } catch (_e) {
    /* keep what is on screen */
  }
}

export async function liveRt(op, r, extra) {
  try {
    const res = await LIVE.routineOp(op, r.id, extra)
    if (res && res.ok === false) toast(res.error || 'That did not work', null, 'danger')
  } catch (_e) {
    toast('Zod could not reach its server', null, 'danger')
  }
  await liveRoutines()
}

if (LIVE)
  every(() => {
    if (!document.hidden && (st.view === 'Routines' || st.view === 'Home' || st.bgRuns)) liveRoutines()
  }, 6000)

V.LIVE_FILES = []

/* attachments: the picked files are uploaded to the app (/api/attachments), then go with the next message by id, as in the old composer */
/** Upload picked, dropped or pasted files and put them on the next message. */
async function uploadFiles(list) {
  for (const f of Array.from(list || [])) {
    if (f.size > 50 * 1024 * 1024) {
      toast(`${f.name} is larger than 50 MB`, null, 'danger')
      continue
    }
    try {
      const r = await fetch('/api/attachments', {
          method: 'POST',
          headers: {
            'x-file-name': encodeURIComponent(f.name || 'file'),
            'content-type': f.type || 'application/octet-stream',
          },
          body: f,
        }),
        j = await r.json()
      if (!j.ok) throw new Error(j.error || 'upload failed')
      st.att.push([j.file.name, j.file.sizeText || '', j.file.id, j.file.type || ''])
      dirty()
    } catch (e) {
      toast(`Could not attach ${f.name}: ${e.message || 'upload failed'}`, null, 'danger')
    }
  }
  G.focusSink()
  dirty()
}

export function pickRealFiles() {
  const inp = document.createElement('input')
  inp.type = 'file'
  inp.multiple = true
  inp.onchange = () => uploadFiles(inp.files)
  inp.click()
}

// pictures (and files) can also be pasted or dropped anywhere in the window while a chat or the home screen is open
{
  const ac = new AbortController(),
    usable = () => LIVE && (st.view === 'chat' || st.view === 'Home') && !st.modal
  window.addEventListener(
    'paste',
    (e) => {
      const fs = Array.from(e.clipboardData?.files || [])
      if (!fs.length || !usable()) return
      e.preventDefault()
      uploadFiles(fs)
    },
    { signal: ac.signal },
  )
  window.addEventListener('dragover', (e) => e.preventDefault(), { signal: ac.signal })
  window.addEventListener(
    'drop',
    (e) => {
      e.preventDefault()
      const fs = Array.from(e.dataTransfer?.files || [])
      if (fs.length && usable()) uploadFiles(fs)
    },
    { signal: ac.signal },
  )
}

export async function liveSend(id, text, replaceMsg) {
  if (replaceMsg) {
    const L = msgsOf(id),
      i = L.indexOf(replaceMsg)
    if (i >= 0) L.splice(i, 1)
  }
  st.busy = true
  st.stick = true
  st.chatSc = Infinity
  dirty()
  let res
  try {
    const fl = V.LIVE_FILES
    V.LIVE_FILES = []
    if (!st.projOf[id] && projOfConv(conv(id))) st.projOf[id] = projOfConv(conv(id)) // a chat sent from keeps its folder for good
    res = await LIVE.send(id, text, { ...(fl.length ? { files: fl } : {}), folder: folderNow(id), ...G.panelExtra?.() })
  } catch (_e) {
    res = { ok: false, error: 'Zod could not reach its server.' }
  }
  if (!res || res.ok === false) {
    LIVE_OPEN.delete(id)
    G.zodSay(`**Zod could not start that.** ${res?.error || 'The server did not answer.'}`)
    liveNext()
  }
}

Object.assign(G, { LIVE, copyText, liveSyncSettings, pickReply, stopStream, toast })
