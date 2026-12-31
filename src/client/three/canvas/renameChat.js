import { conv, dirty, msgsOf, navBack, st } from './appState.js'
import { cx } from './bidi.js'
import { dragTo } from './caret.js'
import {
  LIVE,
  liveMode,
  openMenu,
  serverChatIds,
  setRight,
  setSidebar,
  setTab,
  toast,
  toggleTheme,
} from './chatActions.js'
import { relayWord } from './daemonNeeded.js'
import { goHome, openWall } from './homePage.js'
import { applyDrag, cv, focusSink, pick, ti } from './inputAndLoop.js'
import { newChat } from './newChat.js'
import { goPage } from './pageWidgets.js'
import { dragSelect, textAt } from './selectText.js'
import { isFull, openSearch } from './settingsPage.js'
import { G, V } from './shared.js'
import { dropConv } from './sidebar.js'
import { openSettings } from './sidePanels.js'
import { tableStep } from './tableStack.js'
import { clamp } from './uiControls.js'

cv.addEventListener('pointermove', (e) => {
  const x = cx(e),
    y = e.clientY
  st.mouse = [x, y]
  if (st.drag) {
    applyDrag(x, y)
    return
  }
  if (V.press?.sel && st.down && !V.press.touch) {
    if (Math.hypot(x - V.press.x, y - V.press.y) > 3) V.press.moved = true
    if (V.press.moved) {
      dragSelect(x, y)
      return
    }
  }
  if (V.press?.tsel && st.down && !V.press.touch) {
    if (Math.hypot(x - V.press.x, y - V.press.y) > 3) V.press.moved = true
    if (V.press.moved && dragTo(x, y)) {
      dirty()
      return
    }
  }
  if (V.press?.r?.hs && Math.hypot(x - V.press.x, y - V.press.y) > 6) {
    V.press.moved = true
    const hid = V.press.r.hs,
      hmx = st.hsMax?.[hid] || 0
    st.hsc[hid] = clamp((st.hsc[hid] || 0) - (x - (V.press.lx == null ? V.press.x : V.press.lx)), 0, hmx)
    V.press.lx = x
    dirty()
    return
  }
  if (V.press?.r?.rowDrag && !V.press.touch && !st.dragConv && Math.hypot(x - V.press.x, y - V.press.y) > 6) {
    st.dragConv = { id: V.press.r.rowDrag, on: true }
    V.press.moved = true
  }
  if (st.dragConv) {
    cv.style.cursor = 'grabbing'
    dirty()
    return
  }
  if (V.press?.touch) {
    if (!V.press.moved && Math.hypot(x - V.press.x, y - V.press.y) > 8) V.press.moved = true
    if (V.press.moved) {
      const d = V.press.last - y
      V.press.last = y
      scrollAt(V.press.x, d)
      dirty()
      return
    }
  }
  if (e.pointerType !== 'mouse') return
  st.mouseAt = performance.now()
  st.mouseIn = true
  const r = pick(x, y),
    id = r ? r.id : null
  cv.style.cursor = r ? r.cur : textAt(x, y) ? 'text' : 'default'
  if (id !== st.hover) {
    st.hover = id
    dirty()
  }
})

cv.addEventListener('pointerleave', () => {
  st.mouseIn = false
  dirty()
})

cv.addEventListener('pointerup', (e) => {
  st.down = false
  const p = V.press
  V.press = null
  st.pressId = null
  dirty()
  if (st.drag) {
    const _dg = st.drag
    st.drag = null
    V.persist()
    dirty()
    return
  }
  if (st.dragConv) {
    dropConv(st.dragConv.id, e.clientY)
    st.dragConv = null
    dirty()
    return
  }
  if (!p || p.moved) return
  const r = pick(cx(e), e.clientY)
  if (st.kb === 'rename' && !(r && r.kb === 'rename')) commitRename()
  st.kb = r?.kb
    ? r.kb
    : r && (r.id === 'bd' || r.id === 'mbox')
      ? st.kb
      : st.modal && st.modal.type === 'palette' && r?.id.startsWith('pal')
        ? null
        : null
  V.lastPress = r?.id || '' // copyText() uses it to tell which button copied (copyFeedback.js)
  if (r?.fn) r.fn()
  V.lastPress = '' // a copy made with the keyboard afterwards belongs to no button
  if (st.kb) focusSink()
  else ti.blur()
  if (p.touch) st.hover = null
  dirty()
})

cv.addEventListener('pointercancel', () => {
  st.down = false
  V.press = null
  st.drag = null
  st.dragConv = null
})

cv.addEventListener('pointerleave', () => {
  st.hover = null
  dirty()
})

function exportChatMd() {
  const c = conv(st.sel),
    l = msgsOf(st.sel),
    md =
      '# ' +
      (c?.title || 'Chat') +
      '\n\n' +
      l.map((m) => (m.r === 'u' ? '**You**\n\n' : '**Zod**\n\n') + (m.t || '')).join('\n\n---\n\n') +
      '\n'
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
  a.download = `${(c?.title || 'chat').replace(/[^\w.-]+/g, '-').slice(0, 60)}.md`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  toast('Chat exported as markdown')
}

function wishChat(t) {
  st.input = t
  st.view = 'chat'
  st.kb = 'input'
  focusSink()
  dirty()
}

function quickMenu(x, y) {
  const full = isFull(),
    c = conv(st.sel),
    inChat = st.view === 'chat' && c && !c.fresh
  if (!LIVE) {
    /** @type {{ label: string, ic: string, hint?: string, fn: () => unknown }[]} */
    const items = [
      { label: 'New session', ic: 'plus', fn: () => newChat() },
      { label: 'Search', ic: 'search', fn: () => openSearch() },
      { label: 'Home', ic: 'home', fn: () => goHome() },
      { label: 'Routines', ic: 'clock', fn: () => goPage('Routines') },
      { label: 'Connectors', ic: 'plug', fn: () => goPage('Connectors') },
      { label: st.sidebar ? 'Hide sidebar' : 'Show sidebar', ic: 'sidebar', fn: () => setSidebar(!st.sidebar) },
      { label: st.right ? 'Hide details' : 'Show details', ic: 'panel', fn: () => setRight(!st.right) },
      { label: 'Wallpaper', ic: 'image', fn: () => openWall() },
      { label: 'Toggle theme', ic: 'sun', fn: () => toggleTheme() },
      {
        label: 'Settings',
        ic: 'gear',
        fn: () => {
          openSettings()
          dirty()
        },
      },
    ]
    if (full)
      items.unshift({
        label: 'Close this page',
        ic: 'close',
        fn: () => {
          navBack()
        },
      })
    openMenu(x, y, items)
    return
  }
  // the quick menu: few rows, one size. What the sidebar already holds (the pages, the account) is not repeated here.
  /** @type {{ label: string, ic: string, hint?: string, fn: () => unknown }[]} */
  const items = [
    { label: 'New chat', ic: 'newchat', hint: 'Ctrl N', fn: () => newChat() },
    { label: 'Search', ic: 'search', hint: 'Ctrl K', fn: () => openSearch() },
  ]
  if (inChat)
    items.push(
      {
        label: relayWord('Make it a relay', 'Make it a routine'),
        ic: relayWord('relay', 'clock'),
        fn: () => wishChat(`Make a ${relayWord('relay', 'routine')} from this chat: ${c.title}`),
      },
      {
        label: 'Compact this chat',
        ic: 'expand',
        fn: () => {
          if (!msgsOf(st.sel).length) {
            toast('Nothing to compact yet')
            return
          }
          LIVE.compact(st.sel).then(
            (j) =>
              toast(
                j.ok ? 'The older part of this chat was summarised' : j.reason || 'Could not compact this chat',
                null,
                j.ok ? 'success' : 'danger',
              ),
            () => toast('Zod could not reach its server', null, 'danger'),
          )
        },
      },
      { label: 'Export as markdown', ic: 'download', fn: () => exportChatMd() },
    )
  items.push(
    {
      label: st.settings.yolo ? 'Ask first' : 'Auto',
      ic: 'check',
      fn: () => liveMode(st.settings.yolo ? 'Ask' : 'Auto'),
    },
    { label: 'Notifications', ic: 'bell', fn: () => setTab(1) },
    { label: 'Settings', ic: 'gear', hint: 'Ctrl ,', fn: () => openSettings() },
  )
  if (full)
    items.unshift({
      label: 'Close this page',
      ic: 'close',
      fn: () => {
        navBack()
      },
    })
  openMenu(x, y, items)
  if (st.menu) st.menu.fixed = 224 // one size for every quick menu
}

cv.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const r = pick(cx(e), e.clientY)
  if (r?.ctx) {
    r.ctx()
    dirty()
  } else quickMenu(cx(e), e.clientY)
})

function scrollAt(x, d) {
  st.scrollT = performance.now()
  dirty()
  if (st.navOpen) {
    st.navOff = (st.navOff == null ? 0 : st.navOff) + Math.sign(d)
    return
  }
  if (st.menu) {
    st.menu.off = (st.menu.off || 0) + Math.sign(d) * 2
    return
  }
  if (st.modal?.type === 'settings') {
    st.setSc += d
    return
  }
  if (st.modal?.type === 'page') {
    st.pageSc += d
    return
  }
  if (st.modal?.type === 'search') {
    st.fpSc += d
    return
  }
  if (st.modal) return
  if (V.SPLIT && x >= V.W - V.CPW) {
    st.scrollTo = null
    st.chatSc += d
    if (d < 0) st.stick = false
    return
  }
  if (st.view === 'Settings') {
    st.setSc += d
    return
  }
  if (st.view === 'Search') {
    st.fpSc += d
    return
  }
  if (!V.SPLIT && st.sidebar && x < V.SBW) {
    st.sideT = clamp((st.sideT == null ? st.sideSc : st.sideT) + d, 0, Math.max(0, st.sideMax || 0))
  } else if (!V.SPLIT && st.right && x >= V.W - V.RPW) st.rightSc += d
  else if (st.view === 'chat') {
    st.scrollTo = null
    st.chatSc += d
    if (d < 0) st.stick = false
  } else st.pageSc += d
}

cv.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    const dyW = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY
    // sideways over a table (Shift with the wheel, or a trackpad swipe) moves its columns
    const tb = String(st.hover || '')
    if (tb.startsWith('tbl:') && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
      tableStep(tb.slice(4), (e.deltaX || e.deltaY) > 0 ? 1 : -1)
      return
    }
    if (st.view === 'chat' && st.hover === 'nav' && st.rlGeom && st.navItems) {
      // wheel over the message navigator scrolls its ticks, not the chat
      const mo = Math.max(0, st.navItems.length - (st.rlGeom.vis || 0))
      st.rlOff = Math.min(mo, Math.max(0, (st.rlOff || 0) + dyW / 50))
      st.rlManual = Date.now()
      dirty()
      return
    }
    if (st.modal?.type === 'deck') {
      G.deckWheel(dyW)
      return
    }
    const bx = st.setBox,
      hv = String(st.hover || '')
    if (
      bx &&
      st.setOpen === bx.id &&
      bx.maxSc > 0 &&
      hv.startsWith(bx.id) &&
      (hv.endsWith('box') || hv[bx.id.length] === 'o')
    ) {
      st.setSc = Math.min(bx.maxSc, Math.max(0, (st.setSc || 0) + dyW)) // the open picker scrolls inside its own box
      dirty()
      return
    }
    scrollAt(cx(e), dyW)
    dirty()
  },
  { passive: false },
)

export function commitRename() {
  if (st.ren) {
    const c = conv(st.ren.id)
    if (c && st.ren.text.trim()) {
      c.title = st.ren.text.trim()
      V.persist()
      if (LIVE && serverChatIds.has(c.id)) LIVE.chatOp('rename', c.id, c.title).catch(() => {})
    }
    st.ren = null
  }
  st.kb = null
}
