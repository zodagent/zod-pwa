import { updateView } from '../zodLive.js'
import { conv, dirty, H_, projectsAll, projOfConv, RUNNING, select, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { text } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { DS, every, MONO } from './renderCore.js'
import { G, V } from './shared.js'
import { recentNow } from './sidebarRecent.js'
import { listItems, SIDE_LISTS } from './sideLists.js'
import { drawStatus, statusNow } from './statusLive.js'

/** A folder shows its 7 newest chats, then a Load more row; the sidebar shows 7 folders, then its Load more row. */
export const CHAT_CAP = 7
export const FOLDER_CAP = 7

export function sideLayout() {
  const rows = []
  DATA.nav.forEach(([n, ic], i) => {
    rows.push({ k: 'nav', n, ic, y: 63 + 34 * i })
  })
  let y = 63 + 34 * DATA.nav.length
  settingsItems().forEach((it, i) => {
    rows.push({ k: 'tool', it, i, y })
    y += 34
  })
  // what waits for you: an approval is answered right here, in the sidebar, without opening the chat
  const waiting = (st.notes || []).filter((n) => n.approval)
  if (waiting.length) {
    y += 6
    rows.push({ k: 'needhead', n: waiting.length, y })
    y += 28
    waiting.slice(0, 3).forEach((n) => {
      rows.push({ k: 'need', n, y })
      y += 28
    })
    y += 6
  }
  SIDE_LISTS.forEach((l) => {
    rows.push({ k: 'xgrp', l, y })
    y += 34
    if (st.xopen?.[l.key]) {
      const items = listItems(l.key)
      items.forEach((it) => {
        rows.push({ k: 'xitem', key: l.key, it, y })
        y += 30
      })
      rows.push({ k: 'xnew', key: l.key, y })
      y += 30
    }
  })
  y += 18
  const q = st.search.trim().toLowerCase()
  const kidsHidden = (c) => {
    if (RUNNING.has(c.id)) return false // a sub-agent at work is always in view, even under a folded parent
    let pid = c.parent
    for (let n = 0; pid && n < 8; n++) {
      if (st.fold[pid]) return true
      const pc = conv(pid)
      pid = pc?.parent
    }
    return false
  }
  // a folder's chats: its 7 newest, then a Load more row that adds 7 more (st.smore is keyed by the folder)
  const shown = (key, list) => {
    const want = list.filter((c) => !kidsHidden(c))
    const cap = CHAT_CAP + (st.smore?.[key] || 0)
    return { out: want.slice(0, cap), cut: want.length > cap, open: (st.smore?.[key] || 0) > 0, key }
  }
  // the row under a folder's chats: Load more while there are more, Show less once it was loaded (both, when both are true)
  const moreRow = (sh, y) => ({ k: 'morechat', key: sh.key, y, more: sh.cut, less: sh.open })
  if (q) {
    // every word typed must be in the title (in any order); the results sit under the folder they come from, so you can see where each is
    const words = q.split(/\s+/).filter(Boolean),
      folderOf = (c) => {
        if (c.pin && !c.parent) return { label: 'Pinned' }
        const pid = LIVE && projOfConv(c)
        const pj = pid && projectsAll().find((p) => p.id === pid)
        return pj ? { label: pj.name, proj: pj } : { label: DATA.groups[c.g] || 'Chats' }
      },
      found = V.convs.filter((c) => words.every((w) => c.title.toLowerCase().includes(w))),
      folders = []
    found.forEach((c) => {
      const f = folderOf(c)
      let slot = folders.find((x) => x.label === f.label)
      if (!slot) {
        slot = { ...f, list: [] }
        folders.push(slot)
      }
      slot.list.push(c)
    })
    let iy = y,
      cut = false
    folders.forEach((f) => {
      rows.push({ k: 'grp', label: f.label, proj: f.proj, gi: `s:${f.label}`, search: f.list.length, y: iy })
      iy += 34
      const key = `s:${f.label}`,
        sh = shown(key, f.list)
      sh.out.forEach((c) => {
        rows.push({ k: 'item', c, y: iy })
        iy += 34
      })
      if (sh.cut || sh.open) {
        rows.push(moreRow(sh, iy))
        iy += 30
        cut = true
      }
      iy += 18
    })
    if (!folders.length) {
      rows.push({ k: 'hint', label: 'Nothing found', y: iy })
      iy += 34
    }
    return { rows, end: iy + 40, more: cut }
  }
  // the chats being answered right now sit at the top, always in view (even under a folded folder or past the page of chats shown), and ONLY there:
  // a chat is listed once, so it is not also under Pinned, Recent and its folder; it goes back to its place when its answer is done
  let more = false // a folder or the chat list has more than it shows: the Load more rows say so
  const active = LIVE ? V.convs.filter((c) => RUNNING.has(c.id)) : []
  const idle = (c) => !(LIVE && RUNNING.has(c.id))
  if (active.length) {
    rows.push({ k: 'grp', label: 'Active', gi: -3, y })
    let iy = y + 34
    const sh = shown('act', active)
    sh.out.forEach((c) => {
      rows.push({ k: 'item', c, y: iy })
      iy += 34
    })
    if (sh.cut || sh.open) {
      rows.push(moreRow(sh, iy))
      iy += 30
    }
    y = iy - 34 + 52
  }
  const pinned = V.convs.filter((c) => c.pin && !c.parent && idle(c))
  if (pinned.length) {
    rows.push({ k: 'grp', label: 'Pinned', gi: -2, y })
    let iy = y + 34
    const sh = shown('pin', pinned)
    sh.out.forEach((c) => {
      rows.push({ k: 'item', c, y: iy })
      iy += 34
    })
    if (sh.cut || sh.open) {
      rows.push(moreRow(sh, iy))
      iy += 30
      more = true
    }
    y = iy - 34 + 52
  }
  // the latest chats, each with its folder and an × to take it off this list
  const recent = LIVE ? recentNow(Number.POSITIVE_INFINITY).filter(({ c }) => idle(c)) : []
  if (recent.length) {
    rows.push({ k: 'grp', label: 'Recent', gi: -4, y })
    let iy = y + 34
    if (!st.gfold[-4]) {
      // paged like every other list: a page of chats, then Load more and Show less (not a fixed number)
      const folderOf = new Map(recent.map((r) => [r.c.id, r.folder])),
        sh = shown(
          'rec',
          recent.map((r) => r.c),
        )
      sh.out.forEach((c) => {
        rows.push({ k: 'recent', c, folder: folderOf.get(c.id), y: iy })
        iy += 34
      })
      if (sh.cut || sh.open) {
        rows.push(moreRow(sh, iy))
        iy += 30
        more = true
      }
    }
    y = iy - 34 + 52
  }
  const projRows = () => {
    if (!LIVE) return
    const all = projectsAll()
    const fcap = FOLDER_CAP + (st.fmore || 0)
    const list = all.slice(0, fcap)
    list.forEach((pj) => {
      rows.push({ k: 'grp', label: pj.name, gi: `p:${pj.id}`, proj: pj, y })
      let iy = y + 34
      if (!st.gfold[`p:${pj.id}`]) {
        const inFolder = V.convs.filter((c) => c.g === 1 && projOfConv(c) === pj.id && !(c.pin && !c.parent)),
          mine = inFolder.filter(idle)
        const sh = shown(`p:${pj.id}`, mine)
        sh.out.forEach((c) => {
          rows.push({ k: 'item', c, y: iy })
          iy += 34
        })
        if (sh.cut || sh.open) {
          rows.push(moreRow(sh, iy))
          iy += 30
          more = true
        }
        if (!inFolder.length) {
          rows.push({ k: 'hint', label: 'No chats yet. Use + to start one here.', y: iy })
          iy += 34
        }
        y = iy - 34 + 52
      } else y += 52
    })
    if (all.length > fcap || (st.fmore || 0) > 0) {
      rows.push({ k: 'morefold', y, more: all.length > fcap, less: (st.fmore || 0) > 0 })
      y += 34
      more = true
    }
  }
  DATA.groups.forEach((label, g) => {
    if (!label) return
    rows.push({ k: 'grp', label, gi: g, y })
    let iy = y + 34
    if (!st.gfold[g]) {
      const mine = V.convs.filter(
        (c) => c.g === g && !(LIVE && g === 1 && projOfConv(c)) && !(c.pin && !c.parent) && idle(c),
      )
      const sh = shown(`g:${g}`, mine)
      sh.out.forEach((c) => {
        rows.push({ k: 'item', c, y: iy })
        iy += 34
      })
      if (sh.cut || sh.open) {
        rows.push(moreRow(sh, iy))
        iy += 30
        more = true
      }
      y = iy - 34 + 52
    } else y += 52
    // the chats that belong to no folder come first (a new chat starts there, so it is where the eye already is), then each folder's own
    if (g === 1) projRows()
  })
  return { rows, end: y + 40, more }
}

/** the sidebar rows under Search: the wallpaper, the shortcuts and the theme (Settings has its own row at the foot of the sidebar) */
function settingsItems() {
  return [
    { label: 'Wallpaper', ic: 'image', fn: () => G.openWall() },
    { label: 'Keyboard shortcuts', ic: 'keyboard', hint: 'Ctrl /', fn: () => G.openShortcuts() },
  ]
}

/* ---------- the update row: always says where things stand, and what you can do about it ---------- */
export const UPD = { s: null, t: 0, checking: false, until: 0 }
const CHECK_MS = 4000 // a check the person can see lasts at least this long, so its loaders are seen (the answer itself can come in a blink)

/** Where updates stand for the screen: "checking" while a check runs (at least CHECK_MS), else what the updater said. Every place that shows the update reads this one. */
export const updView = () =>
  UPD.checking
    ? { kind: 'busy', label: 'Checking for updates…', sub: UPD.s?.current ? `v${UPD.s.current}` : '' }
    : updateView(UPD.s)

export async function liveUpdate(check) {
  if (!LIVE) return
  const t0 = performance.now()
  try {
    if (check) {
      UPD.checking = true
      UPD.until = t0 + CHECK_MS // the newest check sets the end: an earlier one waking up must not cut it short
      dirty()
      await LIVE.checkUpdate()
    }
    UPD.s = await LIVE.updater()
  } catch (_e) {
    UPD.s = { state: 'idle', error: 'Could not reach the update server.' }
  }
  if (check) {
    await new Promise((r) => setTimeout(r, Math.max(0, UPD.until - performance.now())))
    if (performance.now() >= UPD.until) UPD.checking = false
  }
  UPD.t = performance.now()
  dirty()
}

if (LIVE) {
  setTimeout(() => liveUpdate(true), 4000)
  every(() => {
    if (!document.hidden) liveUpdate(false)
  }, 20000)
}

// the row is the button: a click checks, and when an update is waiting the same click installs it (no menu)
export function updateAct() {
  const v = updView()
  if (v.kind === 'busy') return
  if (v.kind === 'update' || v.kind === 'restart') {
    toast('Updating Zod…')
    LIVE.applyUpdate().then(
      () => liveUpdate(false),
      () => toast('The update failed. Try again later.', null, 'danger'),
    )
    return
  }
  toast('Checking for updates…')
  liveUpdate(true).then(() => {
    const v = updateView(UPD.s)
    if (v.kind === 'ok') toast('Zod is up to date')
    else if (v.kind === 'update' || v.kind === 'restart')
      toast(`A newer Zod is ready: ${v.label}. Press the button to install it.`, null, 'info')
    else if (v.kind === 'error') toast(v.label || 'I could not reach the update server', null, 'danger')
  })
}

export function drawUpdateRow(Rr) {
  const v = updView(),
    up = H_('upd'),
    col = {
      ok: '#4ec27a',
      update: '#e8b84a',
      restart: '#e8b84a',
      busy: '#a3a19b',
      error: '#e5534b',
      unknown: '#a3a19b',
    }[v.kind]
  // anything Zod is doing (a chat being answered, a routine, the update) is told here in one line with its own loader; idle, the row says where updates stand
  const live = statusNow(v.kind === 'busy' ? v.label : '')
  if (live) {
    drawStatus(live, 16, 1105, { size: 13.5, maxW: 385 + Rr, time: false, color: up ? '#ffffff' : '#c9c7c1' })
    hit(8, 1090, 403 + Rr, 32, 'upd', () => (live.id ? select(live.id) : G.chatPanel('update'))) // a click goes to the chat that is working
    return
  }
  // plain words: a small square in the colour of how it stands, then what it says (gold when there is something to install)
  if (v.kind === 'busy')
    text(G.brl('cascade'), 24, 1105, {
      size: 14,
      fam: MONO,
      color: col,
      align: 'c',
    })
  else
    icon(
      { ok: 'checkc', update: 'checkUpdate', restart: 'refresh', error: 'warnCircle', unknown: 'warnCircle' }[v.kind],
      24,
      1105,
      16,
      col,
      1.5,
    )
  // a busy badge already drew its own spinner above: its label must not get the automatic one as well
  text(v.label, 44, 1105, {
    size: 13.5,
    weight: v.kind === 'ok' ? 400 : 600,
    color: up ? '#ffffff' : v.kind === 'ok' ? DS.accent : col,
    nb: 1,
  })
  if (v.sub) text(v.sub, 405 + Rr, 1105, { size: 12, color: DS.accent, align: 'r' })
  hit(8, 1090, 403 + Rr, 32, 'upd', () => G.chatPanel('update'))
  if (v.kind === 'busy') st.dirty = true
}

// the opening card's line about updates: it asks once, and says where the check stands
function startupUpdateLine() {
  if (!LIVE) return ''
  if (!UPD.t && !UPD.asked) {
    UPD.asked = true
    liveUpdate(true)
  }
  if (!UPD.s || UPD.checking) return 'Checking for updates…'
  const v = updView()
  return v.sub ? `${v.label} · ${v.sub}` : v.label
}

Object.assign(G, { startupUpdateLine })
