import { yesNo } from '../../../shared/yes-no.js'
import { answerApproval } from './approvalCard.js'
import { conv, dirty, msgsOf, select, st } from './appState.js'
import {
  LIVE,
  liveMode,
  liveSend,
  pickReply,
  setRight,
  setSidebar,
  stopStream,
  toast,
  toggleTheme,
} from './chatActions.js'
import { openFolderPicker } from './folderInline.js'
import { DATA, I } from './hitRegions.js'
import { newChat } from './newChat.js'
import { queueDrop, queueOf, queuePush, queueShift } from './queue.js'
import { G, V } from './shared.js'

export function reply(id, userText, replaceMsg) {
  stopStream()
  if (LIVE) {
    liveSend(id, userText, replaceMsg)
    return
  }
  const _cm = conv(id),
    pr = pickReply(userText),
    m = replaceMsg || { r: 'a', t: '', shown: 0 }
  const prev = replaceMsg ? replaceMsg.t : null
  m.t = pr.text
  m.follow = pr.follow
  m.shown = 0
  m.smooth = true // the canvas types it out evenly (chatView.js)
  m.thinking = true
  m.fb = null
  m.ts = Date.now()
  m.model = st.model
  m.steps = ['Read the request', 'Checked the chat and the app state', 'Wrote the answer']
  if (replaceMsg) {
    m.versions = (m.versions?.length ? m.versions : [prev]).concat([m.t])
    m.vi = m.versions.length - 1
  }
  if (!replaceMsg) msgsOf(id).push(m)
  st.busy = true
  st.stick = true
  st.chatSc = Infinity
  const t0 = setTimeout(() => {
    m.thinking = false
    const timer = setInterval(() => {
      if (st.stick) st.chatSc = Infinity
      dirty()
      if (m.shown >= m.t.length) {
        clearInterval(timer)
        st.stream = null
        st.busy = false
        V.persist()
        dirty()
        if (queueOf(st, id).length) {
          const nx = queueShift(st, id)
          V.persist() // the queue changed: written at once
          setTimeout(() => send(nx), 350)
        }
      }
    }, 24)
    if (st.stream) st.stream.timer = timer
  }, 800)
  st.stream = { id, msg: m, t0, timer: null }
  dirty()
}

/** A waiting message is a whole message: its text and the files it was sent with, so a queued image still arrives. */
const asMsg = (m) => (m && typeof m === 'object' ? m : { t: String(m == null ? '' : m), att: [] })

/** The attachments a send should carry: the ones handed in (a drained queue row) or what is in the composer. */
function wantAtt(attOverride) {
  if (Array.isArray(attOverride)) return attOverride.slice()
  return st.att.slice()
}

export function send(t, attOverride) {
  // the first message is a click or a key: the moment the browser lets Zod ask to tell you when it is done and the page is behind another
  if (typeof Notification !== 'undefined' && Notification.permission === 'default')
    Notification.requestPermission().catch(() => {})
  const msg = asMsg(t)
  if (msg.att?.length && !attOverride) attOverride = msg.att
  t = String(msg.t || '').trim()
  const att = wantAtt(attOverride)
  if (!t && !att.length) return
  if (G.route?.(t)) return // a short "settings" or "routines" takes you there, in the chat
  const id = st.sel,
    c = conv(id)
  if (t[0] === '/') {
    const cmd = t.split(/\s+/)[0]
    st.input = ''
    if (G.slash?.(cmd, t.slice(cmd.length).trim(), t)) return // the places, the model, the folder, the mode: answered in the chat
    if (cmd === '/clear') {
      st.msgs[id] = []
      V.persist()
      dirty()
      return
    }
    if (cmd === '/new') {
      newChat()
      return
    }
    if (cmd === '/status') {
      const on = st.routines.filter((r) => r.on).length,
        un = (st.notes || []).filter((n) => !n.read).length
      zodSay(
        '**Status**\n\n- Model: ' +
          st.model +
          ' (' +
          st.effort +
          ', ' +
          st.mode +
          ')\n- Routines on: ' +
          on +
          ' of ' +
          st.routines.length +
          '\n- Runs today: ' +
          (st.runs || []).length +
          '\n- Unread notifications: ' +
          un +
          '\n- Connected apps: ' +
          Object.keys(st.inst || {}).filter((k) => st.inst[k]).length,
      )
      return
    }
    if (cmd === '/fix') {
      zodSay(
        'I checked the basics:\n\n- Model **linked**\n- Storage **ok**\n- Connectors **' +
          Object.keys(st.inst || {}).filter((k) => st.inst[k]).length +
          ' installed**\n\nNothing looks wrong. If something specific is off, tell me what you saw.',
      )
      return
    }
    if (cmd === '/tour') {
      zodSay(
        '**A short tour**\n\n1. **Home** is where you start, in your own words.\n2. **Routines** are what Zod does by itself.\n3. **Connectors** link your apps.\n\nPress **Ctrl+/** any time for every shortcut.',
      )
      return
    }
  }
  // a question is waiting for an answer (Allow / Deny): "yes" or "no" typed here is that answer; anything else means the person went on, so it is a no
  const asking = msgsOf(id).at(-1)?.approval
  if (st.busy && t && asking?.state === 'pending' && !asking.choices) {
    const said = yesNo(t)
    answerApproval(asking, said === true)
    if (said !== null) {
      st.input = ''
      V.persist()
      toast(said ? 'Allowed' : 'Denied')
      dirty()
      return
    }
  }
  if (st.busy && t && st.edit == null) {
    queuePush(st, { t, att }, id) // this chat's queue, not the whole window's
    st.att = []
    V.persist()
    st.input = ''
    toast(att.length ? 'Queued with its files: Zod answers it next' : 'Queued: Zod answers it next')
    dirty()
    return
  }
  stopStream()
  if (st.edit != null) {
    const l = msgsOf(id)
    l.length = Math.min(l.length, st.edit)
    st.edit = null
  }
  const files = att.map((a) => a[0]),
    fileRefs = att.map((a) => ({ name: a[0], id: a[2] || '', type: a[3] || '' }))
  V.LIVE_FILES = att.filter((a) => a[2]).map((a) => ({ id: a[2], name: a[0], type: a[3] || '', sizeText: a[1] || '' }))
  st.att = []
  msgsOf(id).push({ r: 'u', t, files, fileRefs, ts: Date.now() })
  st.hist2.push(t)
  if (c && c.title === 'New chat' && t) c.title = t.length > 34 ? `${t.slice(0, 34)}…` : t
  st.input = ''
  st.stick = true
  st.chatSc = Infinity
  V.persist()
  reply(id, t)
}

export function compactChat() {
  const l = msgsOf(st.sel)
  if (l.length < 4) {
    toast('Nothing to compact yet')
    return
  }
  const keep = l.slice(-2)
  st.msgs[st.sel] = [
    {
      r: 'a',
      t: 'Earlier messages were compacted into a short summary to free up room.',
      shown: 999,
      ts: Date.now(),
      model: st.model,
    },
  ].concat(keep)
  V.persist()
  toast('Chat { compacted')
  dirty()
}

function zodSay(md) {
  const id = st.sel
  msgsOf(id).push({
    r: 'a',
    t: md,
    shown: md.length,
    ts: Date.now(),
    model: st.model,
    steps: ['Read the request', 'Checked the app state', 'Wrote the answer'],
  })
  st.stick = true
  st.chatSc = Infinity
  V.persist()
  dirty()
}

/* ---------- command palette items ---------- */
export function paletteItems(qq, lim) {
  const acts = [
    { label: 'New session', hint: 'Alt N', ic: 'plus', fn: newChat },
    {
      label: 'Go to Home',
      ic: 'house',
      fn: () => {
        st.view = 'Home'
        if (!st.sbDock) st.sidebar = false
      },
    },
    { label: 'Change wallpaper…', hint: '', ic: 'image', fn: () => G.openWall() },
    {
      label: st.settings.wallOn ? 'Hide wallpaper' : 'Show wallpaper',
      ic: 'image',
      fn: () => {
        st.settings.wallOn = !st.settings.wallOn
        V.persist()
      },
    },
    { label: 'Toggle light / dark theme', hint: 'Ctrl Shift L', ic: 'sun', fn: () => toggleTheme() },
    { label: 'Toggle sidebar', hint: 'Ctrl \\', ic: 'sidebar', fn: () => setSidebar(!st.sidebar) },
    { label: 'Toggle details panel', hint: 'Ctrl I', ic: 'list', fn: () => setRight(!st.right) },
    {
      label: 'Choose the model…',
      ic: 'cpu',
      fn: () => {
        G.openSettings()
      },
    },
    {
      label: 'Open a folder…',
      hint: 'Ctrl Shift O',
      ic: 'folder',
      fn: () => {
        openFolderPicker()
      },
    },
    { label: 'Compact the chat', hint: 'Ctrl Shift K', ic: 'diff', fn: () => compactChat() },
    {
      label: 'Switch Ask / Auto',
      hint: 'Ctrl Shift A',
      ic: 'shield',
      fn: () => {
        liveMode(st.mode === 'Auto' ? 'Ask' : 'Auto')
        toast(`Mode: ${st.mode}`)
      },
    },
    ...G.pageList().map(([n, ic]) => ({ label: `Open ${n}`, ic, fn: () => G.goPage(n) })),
    {
      label: 'Open Settings',
      ic: 'gear',
      fn: () => {
        G.openSettings()
      },
    },
    {
      label: 'Clear this chat',
      ic: 'trash',
      fn: () => {
        st.msgs[st.sel] = []
        V.persist()
      },
    },
  ]
  acts.push({ label: 'Flip through chats', hint: 'Ctrl Shift H', ic: 'chevR', fn: () => G.openDeck() })
  const chats = V.convs.map((c) => ({ label: c.title, hint: 'chat', ic: 'chevR', fn: () => select(c.id) }))
  const q = (qq == null ? st.pal : qq).trim().toLowerCase()
  const all = acts.concat(chats)
  if (!q) return all.slice(0, lim || 9)
  return all.filter((i) => i.label.toLowerCase().includes(q)).slice(0, lim || 9)
}

/* =====================================================================
   WALLPAPER — images come from the WallWidgy API
   GET https://wallwidgy.vercel.app/api/wallpapers?count=&category=&type=&color=
   Drawn by a shader plane (cover-fit, rounded corners, crossfade, parallax).
   A second, pre-blurred copy of the same image.
   ===================================================================== */
Object.assign(DATA, {
  agos: [
    '22h ago',
    '1d ago',
    '1d ago',
    '1d ago',
    '2d ago',
    '2d ago',
    '3d ago',
    '3d ago',
    '4d ago',
    '4d ago',
    '4d ago',
    '5d ago',
    '5d ago',
    '5d ago',
    '6d ago',
    '1w ago',
  ],
  profile: 'Main',
  profiles: ['Main', 'Work', 'Personal'],
  notifications: [
    ['Morning briefing finished', '2m ago'],
    ['Atlassian connector needs sign-in', '1h ago'],
    ['Release notes drafted', '3h ago'],
    ['Weekly review is ready', '1d ago'],
    ['Competitor price watch found 3 changes', '1d ago'],
  ],
  freshDesc:
    'Ask a question, give it a task, or start from one of these. It can read your apps, run routines, and remember what you tell it.',
  prompts: [
    'Explain how the physics cards work',
    'How do I resize the panels?',
    'Switch to light theme',
    'Change my wallpaper',
  ],
  home: [
    ['Search', 'Chats, routines, settings and anything you type', 'search', 'Ctrl K', 'search'],
    ['Routines', 'What Zod does on its own, on a timetable', 'clock', 'Ctrl 4', 'Routines'],
    ['Connectors', 'MCP servers and their tools', 'plug', 'Ctrl 2', 'Connectors'],
    ['Wallpaper', 'Pick a new background from WallWidgy', 'image', '', 'wall'],
    ['Settings', 'Theme, wallpaper, model', 'gear', 'Ctrl ,', 'Settings'],
  ],
})

Object.assign(I, {
  chat: (g) => {
    g.roundRect(3.5, 4, 13, 10, 4)
    g.moveTo(7.5, 14)
    g.lineTo(6.5, 17.5)
    g.lineTo(10.5, 14)
  },
  clock: (g) => {
    g.arc(10, 10, 6.5, 0, 7)
    g.moveTo(10, 6.5)
    g.lineTo(10, 10)
    g.lineTo(12.6, 11.6)
  },
  users: (g) => {
    g.moveTo(10.6, 7)
    g.arc(8, 7, 2.7, 0, 7)
    g.moveTo(3.5, 16.2)
    g.quadraticCurveTo(3.5, 11.5, 8, 11.5)
    g.quadraticCurveTo(12.5, 11.5, 12.5, 16.2)
    g.moveTo(16.2, 7.6)
    g.arc(14, 7.6, 2.2, 0, 7)
    g.moveTo(14.2, 11.6)
    g.quadraticCurveTo(16.8, 11.8, 16.8, 15)
  },
  bell: (g) => {
    g.moveTo(5, 13.5)
    g.lineTo(5, 9)
    g.quadraticCurveTo(5, 4.5, 10, 4.5)
    g.quadraticCurveTo(15, 4.5, 15, 9)
    g.lineTo(15, 13.5)
    g.moveTo(3.8, 14)
    g.lineTo(16.2, 14)
    g.moveTo(8.5, 16.4)
    g.quadraticCurveTo(10, 18, 11.5, 16.4)
  },
  image: (g) => {
    g.roundRect(3, 4, 14, 12, 2.5)
    g.moveTo(9.2, 8.5)
    g.arc(7.8, 8.5, 1.4, 0, 7)
    g.moveTo(3.5, 14.5)
    g.lineTo(8, 10.8)
    g.lineTo(11, 13.2)
    g.lineTo(13.5, 10.8)
    g.lineTo(16.5, 13.5)
  },
  expand: (g) => {
    g.moveTo(11, 4)
    g.lineTo(16, 4)
    g.lineTo(16, 9)
    g.moveTo(16, 4)
    g.lineTo(10.5, 9.5)
    g.moveTo(9, 16)
    g.lineTo(4, 16)
    g.lineTo(4, 11)
    g.moveTo(4, 16)
    g.lineTo(9.5, 10.5)
  },
  newchat: (g) => {
    g.roundRect(3.5, 3.5, 13, 13, 3.2)
    g.moveTo(10, 6.8)
    g.lineTo(10, 13.2)
    g.moveTo(6.8, 10)
    g.lineTo(13.2, 10)
  },
})

export const WALL_API = 'https://wallwidgy.vercel.app/api/wallpapers'

/** Send a queued message at once, even while an answer is still marked busy: "Send the next one now" already stopped the run,
    and send() would otherwise push the message straight back into the queue (that is why the button did nothing). */
async function sendNow(msg) {
  const m = asMsg(msg)
  st.busy = false
  queueDrop(st, msg)
  const a = m.att?.length ? m.att : []
  send({ t: m.t, att: a }, a)
}

Object.assign(G, { reply, send, sendNow, zodSay })
