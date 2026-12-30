import { conv, dirty, H_, msgsOf, select, st } from './appState.js'
import { convMenu, copyText, LIVE, NATIVE, setRight, setSidebar, setTab, toast } from './chatActions.js'
import { drawChat } from './chatView.js'
import { playModeSound } from './chime.js'
import { chatText, drawComposer } from './composerAndMarkdown.js'
import { COPIED_GREEN, justCopied } from './copyFeedback.js'
import { drawCornerLogout } from './cornerLogout.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { drawNavPanel, drawRuler, openWall } from './homePage.js'
import { btn, logoWord, rightLayout } from './modals.js'
import { drawPlanSticky } from './planCard.js'
import { recentStep } from './recentChats.js'
import { AN, anim, every, setClip } from './renderCore.js'
import { daemonBadge, daemonPulse } from './settingsDaemon.js'
import { confirmAct } from './settingsNetwork.js'
import { isFull } from './settingsPage.js'
import { G, V } from './shared.js'
import { recentNow } from './sidebarRecent.js'
import { clamp } from './uiControls.js'
import { wallOn } from './wallpaper.js'

/** The header notch's box (x, width, height measured from 40 above the window), between its small resting size and its open size. */
function notchBox(hg, hdrY, gl, gr) {
  const pv = clamp(AN.pv ? AN.pv.v : 1, 0, 1),
    pe = 1 - (1 - pv) ** 3,
    hk = hg ? hg.hk : 1,
    e = hk * hk * (3 - 2 * hk),
    full = hg?.compact
      ? [hg.cxh - hg.openW / 2 - 6, hg.openW + 12, 40 + (hdrY + 38 + (1 - pv) * 14) * pe]
      : [gl - 2, gr + 6 - (gl - 2), 40 + (hdrY + 40 + (1 - pv) * 14) * pe],
    idle = hg?.compact ? [hg.cxh - hg.idleW / 2, hg.idleW, 40 + hdrY + 30] : full
  return [0, 1, 2].map((i) => idle[i] + (full[i] - idle[i]) * e)
}

export function drawMain() {
  const _mainW = V.INS.w,
    cur = conv(st.sel),
    cx0 = V.cx
  st.homeCarve = null
  st.heroes = []
  st.wallTop = 8
  st.rlRect = null
  st.notches = []
  {
    const x0 = V.W >= 600 ? 118 : 100,
      lx1 = x0 + 62 + 24
    if (V.INS.x < lx1) st.notches[4] = [V.INS.x - 40, -40, lx1 - (V.INS.x - 40), 40 + 40]
    const rl = rightLayout(),
      rx0 = rl.start - 6
    if (V.INS.x + V.INS.w > rx0) st.notches[5] = [rx0, -40, V.INS.x + V.INS.w + 40 - rx0, 40 + 40]
  }
  drawCornerLogout() // (its notch is carved into the wallpaper's bottom right corner, the icon sits in it)
  if (st.gut) V.cx = cx0 - st.gut / 2
  if (!wallOn()) rect(V.INS.x, V.INS.y, V.INS.w, V.INS.h, '#1f1f1e', { r: 14 })
  // beside a page (split view) the chat's header stays in the top bar too: its right-hand buttons just stop short of the bell
  const rlStart = rightLayout().start,
    hdrY = !V.SPLIT && V.cx + V.CW / 2 + 24 > rlStart - 8 ? 50 : 3,
    isChat = st.view === 'chat' || V.SPLIT,
    fresh = isChat && cur?.fresh && msgsOf(st.sel).length === 0,
    // in the top bar the messages start just under the notch, so the wallpaper shows on both sides of it and its edge follows the notch's curve
    CT = hdrY < 20 && V.CW + 36 >= 560 ? 36 : hdrY + 40,
    gl = V.cx - V.CW / 2 - 18,
    gr = V.SPLIT ? Math.min(V.cx + V.CW / 2 + 18, rlStart - 12) : V.cx + V.CW / 2 + 18
  if (isChat && !fresh) {
    st.chatVis = [CT, V.VB]
    st.navItems = []
    V.dry = true
    V.pendingCard = null // the measuring pass sets it again when a card asks for the person's OK
    const total = drawChat(0)
    V.dry = false
    st.chatTotal = Math.max(1, total)
    // While an answer is coming, the words being written stay in the middle of the chat (both what came before and what comes next are in view).
    // That needs room below the last line to scroll into, half a screen of it, added only while it is streaming: so the end of the reply can
    // be scrolled up to the middle. The person can still scroll by hand: a wheel or scrollbar move sets st.stick false and the view stays
    // where they left it; it follows again when they come back to the stream (or press Latest).
    const visH = Math.max(1, V.VB - CT),
      streamPad = st.busy ? Math.round(visH / 2) : 0,
      streamTgt = st.busy
        ? Math.max(0, total - (V.VB - CT - 29) + streamPad)
        : Math.max(0, total - (V.VB - CT - 29 - 6))
    st.chatMax = streamTgt
    st.chatFollow = streamTgt
    // a card asking for the person's OK (a new approval) is brought into view as soon as it appears, and while it waits the chat does not
    // jump after the stream: it sits still so the card can be read and answered; answering it hands the view back to the stream
    const card = V.pendingCard
    if (card && card.id !== st.seenApproval) {
      st.seenApproval = card.id
      st.stick = false
      st.scrollTo = clamp((card.top + card.bottom) / 2 + 29 - (V.VB - CT) / 2, 0, st.chatMax)
    } else if (!card && st.seenApproval) {
      st.seenApproval = null // answered: the view follows the stream again
      st.stick = true
      dirty()
    }
    if (st.stick) {
      // it glides to its resting place (not a jump) as the reply grows
      const cur = Number.isFinite(st.chatSc) ? st.chatSc : streamTgt,
        gap = streamTgt - cur
      st.chatSc = Math.abs(gap) < 0.5 || (!st.busy && gap < -2) ? streamTgt : cur + gap * 0.4
      if (st.chatSc !== streamTgt) dirty()
    } else {
      st.chatSc = clamp(st.chatSc, 0, st.chatMax)
      if (st.scrollTo == null && st.chatSc >= streamTgt - 30) st.stick = true
    }
    setClip(CT, V.VB, 14)
    drawChat(CT + 29 - st.chatSc)
    setClip(0, V.H)
    drawPlanSticky(CT) // the plan of the reply being worked on, pinned at the top of the chat
    // no message navigator on a phone (the same V.W < 700 the layout calls phone): the chat needs the width
    const navOn = V.W >= 700 && st.navItems.length >= 2 && st.chatMax > 40,
      showNav = navOn && st.gut > 0
    if (navOn !== st.gut > 0) dirty()
    V.NOSHIFT = true
    if (showNav) drawRuler(CT)
    if (!st.stick) {
      const lab = st.busy ? 'New reply' : 'Latest',
        w = mw(lab, 12.5, 500) + 46,
        id = 'jump'
      rect(V.cx - w / 2, V.VB - 44, w, 32, H_(id) ? '#3a3a38' : '#2d2d2b', { r: 16, stroke: '#454543' })
      text(lab, V.cx - 8, V.VB - 28, { size: 12.5, weight: 500, color: '#e3e1db', align: 'c' })
      icon('chevD', V.cx + w / 2 - 20, V.VB - 27, 13, '#d3d1cb', 1.8)
      hit(V.cx - w / 2, V.VB - 44, w, 32, id, () => {
        st.stick = true
        st.chatSc = Infinity
        dirty()
      })
    }
    V.NOSHIFT = false
  } else if (st.view === 'Home') G.goHome() // a Home screen is a chat now (homePage.js)
  let hg = null
  if (isChat && cur && !fresh) {
    // in the top bar the header is a small notch with just the chat's name, centred like the composer's; the pointer (or a menu) opens it into
    // the full header. Where there is no room for it (a narrow window or a narrow split) it is a plain row and the wallpaper starts under it with a straight edge.
    const compact = hdrY < 20 && gr - gl >= 560,
      hot = st.mouse[0] >= gl - 10 && st.mouse[0] <= gr + 10 && st.mouse[1] <= hdrY + 48 && !st.modal,
      hk = anim('hdrk', !compact || hot || st.menu ? 1 : 0, 9),
      act = hk > 0.6,
      hitIf = (...a) => {
        if (act) hit(...a)
      },
      ga0 = V.GA,
      cxh = (gl + gr) / 2,
      mwC = 0 // the model is not shown in the title bar
    const raw = cur.title
    let title = raw
    const maxT = Math.max(90, Math.min((gr - gl) * 0.36, gr - gl - (V.INS.w < 520 ? 118 : 330)))
    while (mw(title, 14, 500) > maxT && title.length > 3) title = title.slice(0, -2)
    if (title !== raw) title += '…'
    const tw = mw(title, 14, 500),
      id = 'title',
      // opened in the top bar it is still a notch, only as wide as its contents; in the lower band it spans the column
      openW = compact ? Math.min(gr - gl, Math.round(tw + mwC + 70 + 28 + 56)) : gr - gl,
      gl2 = compact ? Math.round(cxh - openW / 2) : gl,
      gr2 = compact ? Math.round(cxh + openW / 2) : gr
    {
      let t0 = raw
      while (mw(t0, 13.5, 500) > 280 && t0.length > 3) t0 = t0.slice(0, -2)
      if (t0 !== raw) t0 += '…'
      const w0 = mw(t0, 13.5, 500)
      hg = { cxh, idleW: Math.round(w0 + 64), hk, compact, openW }
      if (hk < 0.5) {
        V.GA = ga0 * (1 - hk * 2)
        text(t0, cxh - 8, hdrY + 15, { size: 13.5, weight: 500, align: 'c', color: H_(id) ? '#ffffff' : '#cfcdc7' })
        icon('chevD', cxh + w0 / 2 + 4, hdrY + 16, 11, H_(id) ? '#ffffff' : '#8c8a84', 1.6)
        const open_ = () => {
          convMenu(st.sel, Math.round(cxh - 110), hdrY + 40)
          if (st.menu) st.menu.head = t0
        }
        hit(cxh - w0 / 2 - 24, hdrY - 3, w0 + 56, 30, id, open_, { ctx: open_ })
      }
      V.GA = ga0 * G.clamp((hk - 0.45) * 2.2, 0, 1)
    }
    // submerged: no pill or hover box, the controls are just ink on the surface and brighten under the pointer
    text(title, gl2 + 28, hdrY + 16, { size: 14, weight: 500, color: H_(id) ? '#ffffff' : '#dedcd6' })
    icon('chevD', gl2 + 28 + tw + 14, hdrY + 17, 12, H_(id) ? '#ffffff' : '#8c8a84', 1.6)
    hitIf(
      gl2 + 12,
      hdrY,
      tw + 50,
      32,
      id,
      () => {
        convMenu(st.sel, gl2 + 12, hdrY + 52)
        if (st.menu) st.menu.head = title
      },
      {
        ctx: () => {
          convMenu(st.sel, gl2 + 12, hdrY + 52)
          if (st.menu) st.menu.head = title
        },
      },
    )
    let rx = gr2 - 24
    ;[
      [
        'trash',
        'ctr',
        () =>
          confirmAct('clrchat', () => {
            st.msgs[st.sel] = []
            V.persist()
            toast('Chat cleared')
          }),
      ],
      ['copy', 'ccp', () => copyText(chatText())],
    ].forEach(([ic, k, fn]) => {
      const did = ic === 'copy' && justCopied(k)
      icon(did ? 'check' : ic, rx, hdrY + 16, 16, did ? COPIED_GREEN : H_(k) ? '#ffffff' : '#a9a7a1', 1.6)
      hitIf(rx - 15, hdrY + 1, 30, 30, k, fn, { tip: ic === 'trash' ? 'Clear this chat' : 'Copy this chat' })
      rx -= 34
    })
    V.GA = ga0
  }
  if (isChat && cur && !fresh) {
    // one continuous header band: the title on the left and the controls on the right share a single dark shape carved into the wallpaper,
    // with soft inner curves where it meets the wall and a calm entrance that follows the controls' own rise (no overshoot)
    // a header that sits lower (narrow windows) is not carved into the wallpaper: the wallpaper just starts under it, with a straight top edge
    // and clean rounded corners
    if (!hg?.compact) {
      st.wallTop = Math.round(hdrY + 42)
      // nothing is carved around the top-bar buttons either: the wallpaper's top edge is one clean line
      st.notches[4] = null
      st.notches[5] = null
    } else {
      const nb = notchBox(hg, hdrY, gl, gr)
      st.notches[0] = [nb[0], -40, nb[1], nb[2]]
    }
  }
  V.cx = cx0
  if (st.view !== 'Home' && (!isFull() || V.SPLIT)) drawComposer()
  if (isChat && cur && !fresh && st.navOpen) drawNavPanel(gr)
}

function toggleSide() {
  setSidebar(!st.sidebar)
  dirty()
}

export function drawHeader() {
  /* the logo stays as it is; the sidebar button is the panel icon beside it, in the free space before the back and forward arrows (it used to replace the logo on hover) */
  // the chat back/forward arrows belong to chats: beside a page (split view) or on any page they do nothing, so they are not shown
  const onPage = V.SPLIT || (st.view !== 'chat' && st.view !== 'Home')
  logoWord(14, 20, 20)
  const x0 = V.W >= 600 ? 90 : 82
  if (!V.SPLIT) {
    btn('sbtog', 'sidebar', x0, 20, 18, toggleSide, false, '#a9a7a1')
    hit(10, 6, 58, 28, 'logo', toggleSide) // the logo still opens and closes it, as before
  }
  if (V.W >= 600 && !onPage) {
    // the arrows step through the Recent chats of the sidebar: back to the next older one, forward to the next newer one
    const ids = (LIVE ? recentNow(Number.POSITIVE_INFINITY) : []).map((r) => r.c.id) // all of them, as the sidebar lists them (it pages them with Load more)
    const older = recentStep(ids, st.sel, 'back')
    const newer = recentStep(ids, st.sel, 'fwd')
    btn('bk', 'back', x0 + 32, 20, 16, () => older && select(older), false, older ? '#a9a7a1' : '#55534e')
    btn('fw', 'fwd', x0 + 62, 20, 16, () => newer && select(newer), false, newer ? '#a9a7a1' : '#55534e')
  }
}

export function drawHeaderRight() {
  if (st.sidebar && !st.sbDock) return
  const rl = rightLayout()
  rl.items.forEach((it) => {
    if (it.k === 'tab') return // the details button is gone: the context is an answer in the chat
    const x = it.x,
      y = 20,
      id = `hb${it.k}${it.i == null ? '' : it.i}`
    if (it.k === 'tab') {
      const i = it.i,
        on = st.right && st.tab === i
      icon(DATA.tabs[i][0], x, y, 18, on ? '#e8b84a' : H_(id) ? '#f1efe9' : '#a9a7a1', 1.5)
      hit(x - 14, y - 14, 29, 28, id, () => {
        if (st.tab === i && st.right) setRight(false)
        else setTab(i)
      })
    } else if (it.k === 'win') {
      const n = it.n,
        nm = ['min', 'max', 'close'][n]
      btn(
        id,
        nm,
        x,
        y,
        14,
        [
          () => (NATIVE() ? window.zodDesktop.winMinimize() : toast('Minimize (demo)')),
          () => {
            if (NATIVE()) window.zodDesktop.winToggleMaximize()
            else if (document.fullscreenElement) document.exitFullscreen()
            else document.documentElement.requestFullscreen().catch(() => {})
          },
          () => (NATIVE() ? window.zodDesktop.winClose() : toast('Close is disabled on a web page')),
        ][n],
        false,
      )
    } else if (it.k === 'wall') btn(id, 'image', x, y, 18, () => openWall(), st.right && st.tab === 3)
    else if (it.k === 'dot') {
      disc(x, y, 5, '#e8b84a', 0.35)
      disc(x, y, 2.6, '#e8b84a')
      hit(x - 12, y - 12, 24, 24, id, () => toast('Connected · all systems normal'))
    } else if (it.k === 'daemon') {
      // how the daemon (and Chrome through it) stands: green connected, amber half-way, red not running. Pressing it says so, and does the next step.
      const b = daemonBadge()
      btn(
        id,
        'plug',
        x,
        y,
        18,
        () => {
          // the answer is a card in the chat, like every other screen: how it stands, and the next step as buttons
          if (b.act === 'pair' && V.PANEL && window.parent !== window) {
            // in the browser extension's side panel: it arranges the pairing itself
            window.parent.postMessage({ type: 'zod-pair-again' }, '*')
          }
          G.chatPanel('daemon')
        },
        false,
        b.color,
      )
      // a client is calling the daemon right now (Claude Code and the like): a small green dot beside the plug that breathes
      if (daemonPulse()) disc(x + 9, y - 9, 3.2, '#4ec27a', 0.55 + 0.45 * Math.sin(performance.now() / 260))
    } else if (it.k === 'bell') {
      btn(
        id,
        'bell',
        x,
        y,
        18,
        () => {
          if (st.right && st.tab === 1) setRight(false)
          else setTab(1)
        },
        st.right && st.tab === 1,
      )
      {
        const un = (st.notes || []).filter((n) => n.unread).length
        if (un > 0) {
          // the count is plain red words (no pill), big, right beside the bell on its right (rightLayout moved the bell left to make room)
          const label = String(un > 9 ? '9+' : un)
          const lw = mw(label, 13, 700)
          text(label, x + 11, y - 7, { size: 13, weight: 700, color: H_(`${id}n`) ? '#ff6b63' : '#e5534b', nb: 1 })
          // the count opens the notifications too, exactly as the bell does
          hit(x + 10, y - 14, lw + 8, 28, `${id}n`, () => {
            if (st.right && st.tab === 1) setRight(false)
            else setTab(1)
          })
        }
      }
    }
  })
}

/* ---------- right panel (Context / Notifications) ---------- */

/** What the routines that are on ask the window for: a toast and a sound (each once, by its time) and a color theme (while it is on). */
const onNamed = (m, name) => (m.routines || []).some((k) => k.name === name && k.on)
function modeEffects(was, now) {
  const ui = now?.ui || {}
  if (ui.toast?.at > (CX.modeToast ?? Date.now())) toast(ui.toast.text)
  if (ui.sound?.at > (CX.modeSound ?? Date.now())) playModeSound(ui.sound.name)
  CX.modeToast = ui.toast?.at || CX.modeToast || 0
  CX.modeSound = ui.sound?.at || CX.modeSound || 0
  const theme = (m) => (m && !m.safe && m.ui?.from && onNamed(m, m.ui.from) ? m.ui.theme || '' : '')
  if (theme(was) !== theme(now)) G.applyLook?.()
}

/** Look at the routine folders now (the list, what the routines that are on show). Called often, and cheap: the server answers from small files. */
async function refreshFolders() {
  if (!LIVE) return
  try {
    const was = CX.folders
    const now = await LIVE.folders()
    if (!now?.ok) return
    CX.folders = now
    if (JSON.stringify(was) !== JSON.stringify(now)) {
      modeEffects(was, now)
      dirty()
    }
  } catch (_e) {
    /* the list stays as it was */
  }
}
if (LIVE) every(() => (document.hidden ? null : refreshFolders()), 2500)

/* the Context tab with real data: what the agent may reach, how full the context is, and which connectors are linked */
export const CX = { servers: [], cat: [], win: 128000, t: 0, busy: false, term: null, br: null, openKinds: {} }

// while the Context panel is open the background tasks are looked at every few seconds: a job that ends or prints a link shows at once
if (LIVE)
  every(async () => {
    if (document.hidden || !st.right || st.tab !== 0) return
    try {
      const t = await LIVE.terminal()
      if (JSON.stringify(t) !== JSON.stringify(CX.term)) {
        CX.term = t
        dirty()
      }
    } catch (_e) {
      /* the last list stays */
    }
  }, 3000)

export async function liveContext() {
  if (!LIVE || (CX.t && performance.now() - CX.t < 8000)) return
  CX.t = performance.now() || 1
  try {
    CX.servers = await LIVE.connectors()
    CX.win = await LIVE.contextWindow()
    try {
      CX.term = await LIVE.terminal()
    } catch (_e) {
      /* the status lines stay as they were */
    }
    try {
      CX.folders = await LIVE.folders()
    } catch (_e) {
      /* the list stays as it was */
    }
    CX.cat = (await LIVE.catalog()).map((e) => ({
      id: e.id,
      name: e.name,
      cat: e.cat || 'More',
      desc: e.desc || '',
      transport: e.transport || 'stdio',
      app: !!e.app,
      popular: !!e.popular,
      isNew: !!e.isNew,
      entry: e,
      added: !!e.added,
    }))
    CX.loaded = true
    st.inst = {}
    CX.cat.forEach((e) => {
      if (e.added) st.inst[e.id] = true
    })
    CX.servers.forEach((v) => {
      if (v.status === 'connected' || v.id) st.inst[v.id] = true
    })
    dirty()
  } catch (_e) {
    /* keep the last numbers */
  }
}

/* the work folder: its changes, the agent's to-do list for this chat, and a folder chooser */
export const WS = { info: null, t: 0, diffs: {}, open: {}, pick: null, todos: {}, tt: {}, ext: null, extBusy: false }

export async function liveWorkspace(force) {
  if (!LIVE || (!force && WS.t && performance.now() - WS.t < 6000)) return
  WS.t = performance.now() || 1
  try {
    WS.info = await LIVE.workspace()
    dirty()
  } catch (_e) {
    /* keep what is shown */
  }
}

async function liveTodos(id) {
  if (!LIVE || !id || (WS.tt[id] && performance.now() - WS.tt[id] < 5000)) return
  WS.tt[id] = performance.now() || 1
  try {
    WS.todos[id] = await LIVE.todos(id)
    dirty()
  } catch (_e) {
    /* keep what is shown */
  }
}

Object.assign(G, { CX, WS, liveContext, liveTodos })
