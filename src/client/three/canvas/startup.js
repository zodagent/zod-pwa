import { comboOf } from '../../../shared/shortcuts.js'
import { dirty, msgsOf, navBack, st } from './appState.js'
import { replyOf } from './attached.js'
import { arrow, cutSelection, del, put, selectAll, selectedText, targetText } from './caret.js'
import {
  copyText,
  LIVE,
  liveMode,
  openMenu,
  setRight,
  setSidebar,
  startChat,
  stopStream,
  toast,
  toggleTheme,
} from './chatActions.js'
import { startEdit } from './composerAndMarkdown.js'
import { openFolderPicker } from './folderInline.js'
import { DATA } from './hitRegions.js'
import { goHome, homeSend, navStep, openWall, typedHint } from './homePage.js'
import { fit, focusSink, stepRuler, stepScroll, ti } from './inputAndLoop.js'
import { bootWall } from './markdownParser.js'
import { closeModal } from './modals.js'
import { newChat } from './newChat.js'
import { cnAll, goPage } from './pageWidgets.js'
import { closePick, pickKey } from './pickEngine.js'
import { commitRename } from './renameChat.js'
import { AN, every, ui } from './renderCore.js'
import { dropReply } from './replyQuote.js'
import { rtPlan } from './routinePlan.js'
import { clearSelect, hasSelection, selectEverything, selectedPlain } from './selectText.js'
import { paletteItems, reply, send } from './sendAndReply.js'
import { isFull, openSearch } from './settingsPage.js'
import { G, V } from './shared.js'
import { ADD_SHORTCUT_TEXT } from './shortcuts.js'
import { removeShortcut, runShortcut } from './shortcutsRun.js'
import { startWith } from './sideLists.js'
import { openFirstResult, openSettings, searchResults } from './sidePanels.js'
import { composerSugg, sgKey } from './suggest.js'
import './suggestWheel.js'
import './keyNav.js'
import './daemonLive.js'
import { chatTestHooks } from './testHooks.js'
import { applyLook } from './themes.js'
import { loadList, setVideoWall, setWall, uploadWall, wall } from './wallpaper.js'

Object.assign(G, {
  runShortcut,
  removeShortcut,
  askForShortcut: () => startWith(ADD_SHORTCUT_TEXT),
  askZod: startWith, // a new chat with the message box already filled: "just ask Zod" buttons use it
})

addEventListener('keydown', (/** @type {KeyboardEvent & { target: any }} */ e) => {
  if (e.target?.closest?.('.zterm')) return // typing in a terminal is the terminal's own
  const k = e.key,
    ctrl = e.ctrlKey || e.metaKey,
    lk = k.toLowerCase()
  const mine = ctrl || e.altKey ? (st.shortcuts || []).find((x) => x.keys === comboOf(e)) : null
  if (mine) {
    e.preventDefault()
    runShortcut(mine)
    return
  }
  if (ctrl && e.shiftKey && lk === 'h') {
    e.preventDefault()
    G.openDeck()
    return
  }
  if (st.modal?.type === 'deck' && !ctrl && G.deckKey(k)) {
    e.preventDefault()
    return
  }
  if ((e.altKey && !ctrl && k === 'ArrowLeft') || k === 'BrowserBack') {
    e.preventDefault()
    navBack()
    return
  }
  if (ctrl && !e.shiftKey && lk === 'k') {
    e.preventDefault()
    openSearch()
    return
  }
  if (ctrl && lk === 'e') {
    e.preventDefault()
    if (isFull()) st.view = 'chat'
    st.kb = 'input'
    focusSink()
    dirty()
    return
  }
  if (ctrl && k === '/') {
    e.preventDefault()
    G.openShortcuts()
    return
  }
  if (ctrl && k === ',') {
    e.preventDefault()
    openSettings()
    return
  }
  if (e.altKey && !ctrl && lk === 'n') {
    e.preventDefault()
    newChat()
    return
  }
  if (ctrl && !e.shiftKey && k >= '1' && k <= '8') {
    e.preventDefault()
    const pg = ['Home', 'Connectors', 'Routines'][+k - 1]
    if (pg === 'Home') goHome()
    else if (pg) goPage(pg)
    return
  }
  if (ctrl && k === '\\') {
    e.preventDefault()
    setSidebar(!st.sidebar)
    return
  }
  if (e.altKey && !ctrl && lk === 'c') {
    e.preventDefault()
    st.cpHide = !st.cpHide
    dirty()
    return
  }
  if (ctrl && !e.shiftKey && lk === 'i') {
    e.preventDefault()
    setRight(!st.right)
    return
  }
  if (ctrl && e.shiftKey && lk === 'k') {
    e.preventDefault()
    void G.compactNow()
    return
  }
  if (ctrl && e.shiftKey && lk === 'a') {
    e.preventDefault()
    liveMode(st.mode === 'Auto' ? 'Ask' : 'Auto')
    toast(`Mode: ${st.mode}`)
    return
  }
  if (ctrl && e.shiftKey && lk === 'o') {
    e.preventDefault()
    openFolderPicker()
    dirty()
    return
  }
  if (ctrl && e.shiftKey && lk === 'l') {
    e.preventDefault()
    toggleTheme()
    return
  }
  if (ctrl && lk === 'b') {
    e.preventDefault()
    goHome()
    return
  }
  if (ctrl && k === '.') {
    e.preventDefault()
    setRight(!st.right)
    return
  }
  if (ctrl && k === 'Enter' && !st.hide.card && st.sel === 'c0' && st.view === 'chat') {
    st.hide.card = true
    send('Real chat list')
    return
  }
  if (ctrl && k === 'Enter' && st.view === 'chat' && !st.busy) {
    e.preventDefault()
    const l = msgsOf(st.sel),
      lu = [...l].reverse().find((m) => m.r === 'u')
    if (lu) {
      reply(st.sel, lu.t)
    } else toast('Nothing to run yet')
    return
  }
  if (k === 'Escape' && st.navOpen) {
    st.navOpen = false
    dirty()
    return
  }
  if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown') && st.view === 'chat' && !st.modal) {
    e.preventDefault()
    navStep(k === 'ArrowUp' ? -1 : 1)
    return
  }
  if (k === 'Escape' && st.edit != null && !st.modal && !st.menu) {
    st.edit = null
    st.input = ''
    st.att = []
    dirty()
    return
  }
  if (k === 'Escape') {
    if (hasSelection()) clearSelect()
    else if (replyOf(st.att) && !st.modal && !st.menu && !st.pick && !st.rx) dropReply()
    else if (st.rx) st.rx = null
    else if (st.modal) closeModal()
    else if (st.pick) closePick()
    else if (st.menu) st.menu = null
    else if (st.kb === 'input' && !st.pick && st.input && composerSugg().length)
      st.sgDismiss = st.input // Esc closes the / or @ list (it opens again when you type)
    else if (st.kb === 'rename') {
      st.ren = null
      st.kb = null
    } else if (st.kb === 'search') {
      st.search = ''
      st.searching = false
      st.kb = null
    } else if (st.kb) st.kb = null
    else if (isFull()) navBack()
    else if (st.sidebar && !st.sbDock) st.sidebar = false
    else if (st.right && !st.rpDock) st.right = false
    else if (st.busy) stopStream()
    if (!st.kb) ti.blur()
    dirty()
    return
  }
  if (
    ['PageUp', 'PageDown', 'Home', 'End'].includes(k) &&
    st.view === 'chat' &&
    !st.modal &&
    !(st.kb && targetText())
  ) {
    e.preventDefault()
    const pg = Math.max(120, V.VB - V.INS.y - 120)
    if (k === 'PageUp') {
      st.chatSc -= pg
      st.stick = false
    } else if (k === 'PageDown') st.chatSc += pg
    else if (k === 'Home') {
      st.chatSc = 0
      st.stick = false
    } else {
      st.chatSc = Infinity
      st.stick = true
    }
    dirty()
    return
  }
  if (!st.kb && ctrl && lk === 'a' && !e.shiftKey && !st.modal) {
    e.preventDefault()
    selectEverything()
    dirty()
    return
  }
  if (!st.kb && ctrl && lk === 'c' && hasSelection()) {
    e.preventDefault()
    copyText(selectedPlain())
    return
  }
  const key = st.kb
  if (
    key === 'field' &&
    st.field &&
    st.field.key === 'q' &&
    (st.view === 'Search' || st.modal?.type === 'search') &&
    (k === 'ArrowDown' || k === 'ArrowUp')
  ) {
    e.preventDefault()
    const rs = searchResults()
    const n = rs ? rs.length : 0
    st.qSel = Math.max(0, Math.min(Math.max(0, n - 1), (st.qSel || 0) + (k === 'ArrowDown' ? 1 : -1)))
    dirty()
    return
  }
  if (!key) {
    if (k.length === 1 && !ctrl && !e.altKey && st.view === 'chat' && !st.modal) {
      e.preventDefault()
      st.kb = 'input'
      st.input += k
      focusSink()
      st.caret = true
      dirty()
    }
    return
  }
  if (key === 'input' && st.pick && pickKey(k)) {
    e.preventDefault()
    return
  }
  const shift = e.shiftKey
  if (ctrl && lk === 'a') {
    e.preventDefault()
    selectAll()
    dirty()
    return
  }
  if (ctrl && (lk === 'c' || lk === 'x')) {
    const t = selectedText()
    if (t) {
      e.preventDefault()
      copyText(t)
      if (lk === 'x') cutSelection()
      dirty()
    }
    return
  }
  if (
    !e.altKey &&
    (k === 'ArrowLeft' ||
      k === 'ArrowRight' ||
      k === 'Home' ||
      k === 'End' ||
      (key === 'input' && (k === 'ArrowUp' || k === 'ArrowDown') && st.input.includes('\n')))
  ) {
    e.preventDefault()
    arrow(k, { shift, ctrl })
    dirty()
    return
  }
  if (k === 'Enter') {
    e.preventDefault()
    if (key === 'field' && st.field && st.field.key === 'setQ') {
      const q = (st.setQ || '').toLowerCase(),
        op = st.setOptRow
      if (op) {
        const m =
          op.opts.find((o) => String(o).toLowerCase() === q) ?? op.opts.find((o) => String(o).toLowerCase().includes(q))
        const pick = m ?? (op.custom && st.setQ ? st.setQ : null) // nothing in the list fits: a typed name is used as it is
        if (pick != null) {
          op.set(pick)
          st.setOpen = null
          st.kb = null
          dirty()
        }
      }
      return
    }
    if (key === 'field' && st.field && st.field.key === 'q' && st.field.obj?.items) {
      const mm = st.field.obj,
        q = (mm.q || '').toLowerCase(),
        it = mm.items.find((i) => !i.hd && (!q || i.label.toLowerCase().includes(q)))
      if (it) {
        st.menu = null
        st.kb = null
        it.fn()
        dirty()
      }
      return
    }
    if (key === 'field' && st.field && st.field.obj && typeof st.field.obj.onEnter === 'function') {
      st.field.obj.onEnter()
      return
    }
    if (key === 'input' && e.shiftKey) {
      put('\n')
      dirty()
      return
    }
    if (key === 'input') {
      const sgs = st.view === 'Home' ? composerSugg() : st.cg?.sg || [],
        sg0 = sgs.find((r) => r.hot) || sgs[0]
      if (sg0 && (sg0.k === 'ment' || sg0.a !== st.input.trim())) {
        st.input = sg0.ins
        st.caret = true
        dirty()
      } else st.view === 'Home' ? homeSend() : send(st.input)
    } else if (key === 'rename') commitRename()
    else if (key === 'field') {
      if (st.view === 'Search' || st.modal?.type === 'search') openFirstResult()
      else st.kb = null
    } else if (key === 'palette') {
      const it = paletteItems()[st.palSel]
      if (it) {
        st.modal = null
        st.kb = null
        it.fn()
      }
    }
  } else if (k === 'Backspace') {
    e.preventDefault()
    del(-1, ctrl)
  } else if (k === 'Delete') {
    e.preventDefault()
    del(1, ctrl)
  } else if (k === 'ArrowDown' && key === 'palette') {
    e.preventDefault()
    st.palSel++
  } else if (k === 'ArrowUp' && key === 'palette') {
    e.preventDefault()
    st.palSel = Math.max(0, st.palSel - 1)
  } else if (
    ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(k) &&
    key === 'input' &&
    !st.pick &&
    st.input &&
    composerSugg().length
  ) {
    e.preventDefault()
    sgKey(k) // the arrows wrap round, a page moves a window of the list
  } else if (k === 'ArrowUp' && key === 'input') {
    e.preventDefault()
    if (!st.input) {
      const l = msgsOf(st.sel)
      for (let i = l.length - 1; i >= 0; i--)
        if (l[i].r === 'u') {
          startEdit(i)
          break
        }
    } else {
      const h = st.hist2
      if (h.length) {
        st.hi2 = Math.max(0, (st.hi2 == null ? h.length : st.hi2) - 1)
        st.input = h[st.hi2]
      }
    }
  } else if (k === 'ArrowDown' && key === 'input') {
    e.preventDefault()
    const h = st.hist2
    if (st.hi2 != null) {
      st.hi2++
      st.input = st.hi2 >= h.length ? '' : h[st.hi2]
      if (st.hi2 >= h.length) st.hi2 = null
    }
  } else if (k === 'Tab' && key === 'input' && !st.pick && st.input && composerSugg().length) {
    e.preventDefault()
    const r = composerSugg().find((x) => x.hot) // Tab takes the highlighted row, like Enter, without sending
    if (r) st.input = r.ins
  } else return
  st.caret = true
  dirty()
})

// coming back to the window: the field that has the keyboard shows its cursor again
addEventListener('focus', () => {
  if (st.kb) {
    st.caret = true
    dirty()
  }
})

/* the Home hint types itself and its caret blinks: redraw ten times a second while it is showing, not every frame */
let homeSig = ''

every(() => {
  if ((st.view === 'Home' || st.view === 'chat') && !st.input && !document.hidden) {
    const g = `${typedHint()}|${Math.floor(performance.now() / 530) % 2}`
    if (g !== homeSig) {
      homeSig = g
      dirty()
    }
  }
}, 100)

every(() => {
  if (st.busy || st.stream?.msg?.thinking) dirty()
}, 110)

let resizeRaf = 0

addEventListener('resize', () => {
  if (resizeRaf) return
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0
    fit()
    dirty()
  })
})

addEventListener('orientationchange', () =>
  setTimeout(() => {
    fit()
    dirty()
  }, 200),
)

if (window.matchMedia)
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (st.settings.theme === 'auto') {
      applyLook()
    }
  })

window.zod = {
  renameChat: (id, text) => {
    st.ren = { id, text }
    commitRename()
  },
  routineTitles: () => st.routines.map((r) => r.title),
  // for tests: the toast on screen now, and the titles the bell lists
  toastInfo: () => (st.fb ? { msg: st.fb.msg, kind: st.fb.kind } : null),
  noteTitles: () => st.notes.map((n) => n.title),
  chatTitles: () => V.convs.map((c) => c.title),
  routineOp: (...a) => LIVE.routineOp(...a),
  panelInfo: () => G.panelInfo(),
  chatOp: (...a) => LIVE.chatOp(...a),
  startChat,
  ...chatTestHooks,
  // for tests: open Settings, scrolled to one section
  openSettings: (section) => G.openSettings(section),
  wpSet: (patch) => {
    st.wp = { ...st.wp, ...patch }
    wall.listLoading = false
    return loadList(false)
  },
  wpMore: () => loadList(true),
  wpState: () => ({
    n: wall.list.length,
    err: wall.listErr,
    relax: wall.relax?.map((r) => `${r.k}:${r.n}`),
    noMore: wall.noMore,
    wp: st.wp,
    page: wall.page,
  }),
  ids: () => V.regions.map((r) => r.id),
  // for tests: where a control is on the page, so a test can press it with a real pointer
  box: (id) => {
    const r = V.regions.find((q) => q.id === id)
    return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null
  },
  an: AN,
  click: (id) => {
    const r = V.regions.find((q) => q.id === id)
    if (r?.fn) {
      r.fn()
      dirty()
      return true
    }
    return false
  },
  rtPlan,
  newChat,
  goPage,
  cnAll,
  openMenu,
  setVideo: setVideoWall,
  upload: uploadWall,
  ui,
  send,
  toast,
  settle: () => {
    for (const k in AN) AN[k].v = AN[k].t
    dirty()
  },
  st,
  DATA,
  redraw: dirty,
  setWall,
  openWall,
  wall,
  applyLook,
  stepRuler,
  stepScroll,
}

/* ---------- boot + frame loop ---------- */
fit()

st.sidebar = V.W >= 1000

st.right = false

applyLook()
bootWall()

V.last = performance.now()
V.fAcc = 0
V.fN = 0

V.lastT = 0
