import { conv, dirty, H_, projUse, RUNNING, select, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { convMenu, LIVE, projMenu, startChat, toast } from './chatActions.js'
import { chatState, dotLook } from './chatDot.js'
import { drawFolderSwitch } from './composerSwitch.js'
import { disc, markRect, mw, rect, sbar, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { newChat } from './newChat.js'
import { ago, goPage } from './pageWidgets.js'
import { DS, LINE, MONO, setClip, T } from './renderCore.js'
import { G, V } from './shared.js'
import { SHORTCUTS } from './shortcuts.js'
import { wallThemeCard } from './wallThemeCard.js'
import { loadList, uploadWall, wall } from './wallpaper.js'
import { headline, hintLine } from './chatMin.js'
import { tile } from './wallTile.js'
import { favs, showFavsOnly } from './wallFavs.js'
import { setSchema } from './settingsSchema.js'
import { note } from './chatSay.js'
import { groupNotes } from './noteGroups.js'
import { noteRows } from './noteRows.js'
import { drawRecent } from './sidebarRecent.js'
import { CHAT_CAP, drawUpdateRow, FOLDER_CAP, sideLayout } from './sidebarRows.js'
import { newInChat, newLabel, openItem, toggleList } from './sideLists.js'
import { clamp } from './uiControls.js'

export function drawSide() {
  // the search box closes when it loses the keyboard: a click anywhere else, or another field taking focus
  if (st.searching && st.kb !== 'search') {
    st.searching = false
    st.search = ''
    dirty()
  }
  const Rr = V.SBW - 420,
    RWd = 401 + Rr
  if (!st.sbDock) {
    rect(0, 0, V.SBW, V.H, '#1d1c1b')
    rect(V.SBW - 1, 0, 1, V.H, LINE)
  }
  const SB = V.SVB
  const { rows, end } = sideLayout()
  st.sideMax = Math.max(0, end - (SB - 16))
  st.sideSc = clamp(st.sideSc, 0, st.sideMax)
  st.sideRows = []
  setClip(42, SB, 20)
  const panel = st.leftPanel
  const scMode = panel === 'shortcuts'
  const ntMode = panel === 'notifications'
  const apMode = panel === 'appearance'
  const seMode = panel === 'settings'
  const sideMode = scMode || ntMode || apMode || seMode
  if (sideMode) {
    // show panel in the chat-sessions area, keep top links + footer visible
    st.sideMax = 0
  }
  const subLine = (n) => !!(n && (n.body || n.detail || n.kind))
  let panelDrawn = false
  const drawPanelBlock = (startY) => {
    const headY = startY
    const title = ntMode ? 'Notifications' : scMode ? 'Keyboard shortcuts' : apMode ? 'Appearance' : 'Settings'
    if (headY > 20 && headY < SB + 20) {
      icon('arrow', 24, headY, 14, H_('scback') ? '#ffffff' : '#a9a7a1', 1.4)
      text(title, 44, headY, { size: 14.5, weight: 600, color: '#f1efe9', nb: 1 })
      hit(8, headY - 15, RWd, 31, 'scback', () => {
        st.leftPanel = null
        dirty()
      })
    }
    if (scMode) {
      SHORTCUTS.forEach(([keys, label], i) => {
        const yy = startY + 38 + i * 30
        if (yy < 20 || yy > SB + 20) return
        text(label, 20, yy, { size: 13.5, color: '#c3c1bb', nb: 1 })
        text(keys, 401 + Rr, yy, { size: 11.5, color: '#6f6d68', align: 'r', fam: MONO, nb: 1 })
      })
      st.sideMax = Math.max(st.sideMax, startY + st.sideSc + 38 + SHORTCUTS.length * 30 - (SB - 16))
      return
    }
    if (apMode || seMode) {
      const set = st.settings || {}
      const toggle = (k) => {
        set[k] = !set[k]
        dirty()
      }
      if (apMode) {
        rect(12, startY + 20, RWd - 8, Math.max(120, SB - startY - 30), '#232322', { r: 12, stroke: '#2f2f2d' })
        if (!wall.list.length && !wall.listLoading) loadList(false)
        const only = !!st.wallFavOnly
        const all = only ? favs() : [...new Set([...(st.uploads || []), ...wall.list])]
        const page = Math.max(1, Math.floor(st.wallPage || 1))
        const want = (page + 1) * 9
        st.wallN = want
        if (!V.dry && !only && all.length < want && !wall.listLoading && !wall.noMore) loadList(true)
        let yy = startY + 30
        let head = headline(
          20,
          yy,
          RWd - 24,
          set.wallOn === false ? 'Wallpaper hidden' : `Wallpaper on, ${all.length}${wall.noMore ? '' : '+'} pictures`,
          set.wallOn === false ? '#55534e' : '#3fb97a',
        )
        head += hintLine(
          20,
          yy + head,
          RWd - 24,
          [
            { label: 'Show:', dim: true },
            { label: 'All', on: !only, fn: () => showFavsOnly(false) },
            { label: `♥ Favourites (${favs().length})`, on: only, fn: () => showFavsOnly(true) },
            {
              label: 'Add your own',
              fn: () => {
                note('info', 'Choose a picture or video on your computer.')
                uploadWall()
              },
            },
          ],
          'pwa',
        )
        head += 12 + wallThemeCard(20, yy + head + 12, RWd - 24) + 8
        yy += head + 4
        const cols = 2,
          gap = 8,
          tw = Math.floor((RWd - 24 - gap * (cols - 1)) / cols),
          th = Math.round(tw * 0.62)
        const shown = all.slice((page - 1) * 9, page * 9)
        if (!shown.length) {
          text(wall.listLoading ? 'Loading wallpapers…' : 'No wallpapers found.', 20, yy + 12, {
            size: 13,
            color: '#8c8a84',
          })
          yy += 30
        } else {
          shown.forEach((u, i) => {
            tile(
              u,
              `pws${i}`,
              20 + (i % cols) * (tw + gap),
              yy + Math.floor(i / cols) * (th + gap),
              tw,
              th,
              (st.uploads || []).includes(u),
              true,
            )
          })
          yy += Math.ceil(shown.length / cols) * (th + gap) + 8
        }
        const known = Math.max(1, Math.ceil(all.length / 9))
        const hasNext = page < known || (!only && !wall.noMore)
        const nav = [
          {
            label: '‹ Prev',
            dim: page <= 1,
            fn: () => {
              if (page > 1) {
                st.wallPage = page - 1
                dirty()
              }
            },
          },
          { label: `Page ${page}`, dim: true },
          {
            label: 'Next ›',
            dim: !hasNext,
            fn: () => {
              if (hasNext) {
                st.wallPage = page + 1
                dirty()
              }
            },
          },
        ]
        hintLine(20, yy, RWd - 24, nav, 'pwpn')
        yy += 32
        const lang = String(set.lang || set.pfLang || 'English')
        rect(12, yy - 10, RWd - 8, 40, '#232322', { r: 10, stroke: '#2f2f2d' })
        text('Language', 24, yy + 8, { size: 13.5, color: '#d3d1cb', nb: 1 })
        text(lang, 401 + Rr - 8, yy + 8, { size: 12, color: '#8c8a84', align: 'r', nb: 1 })
        yy += 48
        st.sideMax = Math.max(st.sideMax, startY + st.sideSc + (yy - startY) + 30 - (SB - 16))
        return
      }
      const items = [
        ['Sound', set.sound ? 'On' : 'Off', () => toggle('sound')],
        ['Voice', set.voice ? 'On' : 'Off', () => toggle('voice')],
        ['Traces', set.traces ? 'On' : 'Off', () => toggle('traces')],
        ['Plan mode', set.planMode ? 'On' : 'Off', () => toggle('planMode')],
        ['YOLO', set.yolo ? 'On' : 'Off', () => toggle('yolo')],
      ]
      let yy = startY + 38
      items.forEach(([label, val, fn]) => {
        if (yy > 20 && yy < SB + 40) {
          const id = 'sp' + panel + label
          const hv = H_(id)
          rect(12, yy - 10, RWd - 8, 40, hv ? '#2a2a28' : '#232322', { r: 10, stroke: '#2f2f2d' })
          text(label, 24, yy + 8, { size: 13.5, color: hv ? '#ffffff' : '#d3d1cb', nb: 1 })
          if (val) text(String(val), 401 + Rr - 8, yy + 8, { size: 12, color: '#8c8a84', align: 'r', nb: 1 })
          hit(12, yy - 10, RWd - 8, 40, id, () => {
            if (typeof fn === 'function') fn()
          })
        }
        yy += 48
      })
      st.sideMax = Math.max(st.sideMax, startY + st.sideSc + 38 + items.length * 48 - (SB - 16))
      return
    }
    if (seMode) {
      const secs = (typeof setSchema === 'function' ? setSchema() : []).filter((sec) => sec && sec.title)
      let yy = startY + 30
      secs.forEach((sec, si) => {
        if (yy > 20 && yy < SB + 20)
          text(String(sec.title || '').toUpperCase(), 20, yy, { size: 10.5, weight: 700, color: '#8c8a84', nb: 1 })
        yy += 18
        ;(sec.rows || []).forEach((row, ri) => {
          if (!row || row.t === 'preview' || row.t === 'button' || row.t === 'custom') return
          const label = String(row.l || row.label || row.key || row.t || 'Setting')
          let val = ''
          let fn = null
          try {
            if (row.t === 'select') {
              val = String(row.get ? row.get() : '')
              fn = () => {
                const opts = row.opts || []
                const cur = row.get ? row.get() : ''
                const i = Math.max(0, opts.indexOf(cur))
                const next = opts[(i + 1) % (opts.length || 1)]
                if (row.set) row.set(next)
                dirty()
              }
            } else if (typeof (row.get ? row.get() : undefined) === 'boolean') {
              const on = !!(row.get ? row.get() : false)
              val = on ? 'On' : 'Off'
              fn = () => {
                if (row.set) row.set(!on)
                dirty()
              }
            } else if (row.t === 'slider') {
              val = String(row.get ? row.get() : '')
              fn = () => {
                const cur = Number(row.get ? row.get() : 0)
                const step = Number(row.step || 0.05)
                const min = Number(row.min ?? 0),
                  max = Number(row.max ?? 1)
                let next = cur + step
                if (next > max + 0.0001) next = min
                if (row.set) row.set(Number(next.toFixed(3)))
                dirty()
              }
            } else {
              val = row.get ? String(row.get()) : ''
              fn = () => note('info', 'Open full Settings page to edit this field.')
            }
          } catch (_) {}
          const id = `ss${si}_${ri}`
          const hv = H_(id)
          if (yy > 20 && yy < SB + 40) {
            rect(12, yy - 10, RWd - 8, 36, hv ? '#2a2a28' : '#232322', { r: 10, stroke: '#2f2f2d' })
            text(label, 24, yy + 6, { size: 13, color: hv ? '#ffffff' : '#d3d1cb', nb: 1 })
            if (val)
              text(val.length > 26 ? val.slice(0, 25) + '…' : val, 401 + Rr - 8, yy + 6, {
                size: 11.5,
                color: '#8c8a84',
                align: 'r',
                nb: 1,
              })
            if (fn) hit(12, yy - 10, RWd - 8, 36, id, fn)
          }
          yy += 42
        })
        yy += 8
      })
      st.sideMax = Math.max(st.sideMax, startY + st.sideSc + (yy - startY) + 30 - (SB - 16))
      return
    }
    const notes = st.notes || []
    const groups = groupNotes(notes, { folderOf: () => '', titleOf: (id) => String(conv(id)?.title || '') })
    const lines = noteRows(groups)
    const unread = notes.filter((n) => n.unread).length
    if (startY + 8 > 20 && startY + 8 < SB + 20) {
      text(unread ? `${unread} unread` : `${notes.length} notifications`, 20, startY + 8, {
        size: 11.5,
        color: '#8c8a84',
        nb: 1,
      })
      if (unread) {
        const label = 'Mark all read'
        const lw = mw(label, 11.5, 600)
        const lx = 401 + Rr - lw
        text(label, lx, startY + 8, { size: 11.5, weight: 600, color: H_('nall') ? '#ffffff' : '#e8b84a', nb: 1 })
        hit(lx - 6, startY - 4, lw + 12, 20, 'nall', () => {
          for (const n of notes) n.unread = false
          try {
            LIVE?.noteOp('readAll')
          } catch {}
          dirty()
        })
      }
    }
    if (!lines.length) {
      const yy = startY + 44
      if (yy > 20 && yy < SB + 20) text('No notifications', 20, yy, { size: 13.5, color: '#8c8a84', nb: 1 })
      st.sideMax = Math.max(st.sideMax, startY + st.sideSc + 70 - (SB - 16))
      return
    }
    let yy = startY + 34
    lines.slice(0, 40).forEach((ln, i) => {
      const ind = ln.indent || 0
      const h = ln.actions?.length ? 62 : 42
      if (yy > 20 && yy < SB + 60) {
        rect(12 + ind, yy - 10, RWd - 8 - ind, h, '#232322', { r: 10, stroke: '#2f2f2d' })
        disc(24 + ind, yy + 8, 3, ln.markColor || '#6f6d68')
        text(String(ln.text || ''), 36 + ind, yy + 8, { size: 13, color: '#efede7', nb: 1 })
        if (ln.chip) text(String(ln.chip), RWd - 8, yy + 8, { size: 11, color: '#8c8a84', align: 'r', nb: 1 })
        if (ln.sub) text(String(ln.sub), 36 + ind, yy + 26, { size: 11.5, color: '#7f7d78', nb: 1 })
        if (ln.fold) {
          const fx = RWd - 28
          text(ln.fold.open ? '▾' : '▸', fx, yy + 26, { size: 12, color: '#8c8a84', align: 'r' })
          hit(fx - 10, yy + 14, 24, 20, 'nf' + i, ln.fold.fn)
        }
        let ax = 36 + ind
        ;(ln.actions || []).slice(0, 3).forEach((a, j) => {
          const label = String(a.label || '')
          const ww = Math.max(44, label.length * 7 + 14)
          text(label, ax, yy + 46, { size: 11.5, color: a.on ? '#e8b84a' : '#a9a7a1', nb: 1 })
          hit(ax - 4, yy + 36, ww, 18, 'na' + i + '_' + j, a.fn)
          ax += ww + 8
        })
      }
      yy += h + 8
    })
    st.sideMax = Math.max(
      st.sideMax,
      startY +
        st.sideSc +
        38 +
        lines.slice(0, 40).reduce((a, ln) => a + ((ln.actions?.length ? 62 : 42) + 8), 0) -
        (SB - 16),
    )
  }
  rows.forEach((r) => {
    const y = r.y - st.sideSc
    const topRow = ['nav', 'tool', 'needhead', 'need'].includes(r.k)
    if (sideMode && !topRow) {
      if (!panelDrawn) {
        panelDrawn = true
        drawPanelBlock(y)
      }
      return
    }
    if (r.k === 'item') st.sideRows.push({ id: r.c.id, y, g: r.c.g })
    if (y < 20 || y > SB + 20) return
    if (r.k === 'nav') {
      if (r.n === 'Search' && st.searching) {
        // the same row as the others (icon at 26, words at 44), with only a thin line under it: grey, accent while typing; the x clears and closes
        const focus = st.kb === 'search'
        icon('search', 26, y, 14, focus ? DS.accent : '#a9a7a1', 1.4)
        if (st.search) editText(st.search, 44, y, { size: 14.5, color: '#efede7', active: focus, maxW: RWd - 96 })
        else {
          text('Search chats', 44 + caretSlot(focus), y, { size: 14.5, color: '#807e78' })
          if (focus) shapeshifter(44, y, 20, '', 14.5)
        }
        rect(20, y + 14, RWd - 24, 1, focus ? DS.accent : '#3b3b39')
        hit(8, y - 15, RWd - 40, 31, 'sbox', () => {}, { kb: 'search', cur: 'text' })
        if (st.search || focus) {
          icon('x', 388 + Rr, y, 14, H_('sx') ? '#f1efe9' : '#8c8a84', 1.5)
          hit(370 + Rr, y - 12, 28, 24, 'sx', () => {
            st.searching = false
            st.search = ''
            dirty()
          })
        }
        return
      }
      const on = st.view === r.n
      // plain words: the open page is gold with a thin mark at the left, a pointed-at one turns white
      icon(r.ic, 26, y, 14, on ? DS.accent : H_(`n${r.n}`) ? '#ffffff' : '#a9a7a1', 1.4)
      text(r.n, 44, y, {
        size: 14.5,
        weight: on ? 600 : 400,
        color: on ? DS.accent : H_(`n${r.n}`) ? '#ffffff' : '#c3c1bb',
        nb: 1,
      })
      hit(8, y - 15, RWd, 31, `n${r.n}`, () => {
        if (r.n === 'New') newChat()
        else if (r.n === 'Search') G.openSearch()
        else if (r.n === 'Settings') {
          st.leftPanel = st.leftPanel === 'settings' ? null : 'settings'
          dirty()
        } else goPage(r.n)
      })
      if (r.n === 'New') {
        // the folder switch of the composer's bar, at the end of the row
        const right = 8 + RWd - 6
        drawFolderSwitch(right, y, 'ns', right - 44 - mw('New', 14.5, 600) - 14, true)
      }
    } else if (r.k === 'needhead') {
      text(`${r.n} ${r.n === 1 ? 'NEEDS' : 'NEED'} YOU`, 44, y, { size: 10.5, weight: 700, color: DS.accent, nb: 1 })
    } else if (r.k === 'need') {
      const n = r.n,
        done = (ok) => {
          LIVE?.answer(n.approval, ok, '').catch(() => toast('Zod could not send your answer', null, 'danger'))
          st.notes = st.notes.filter((z) => z !== n)
          toast(ok ? 'Allowed' : 'Denied', null, ok ? 'success' : 'info')
          dirty()
        },
        aw = mw('Allow', 12.5, 600),
        dw = mw('Deny', 12.5, 600),
        ax = 401 + Rr,
        ha = H_(`nda${n.id}`),
        hd = H_(`ndd${n.id}`)
      let t = String(n.title || 'Waiting')
      while (t.length > 4 && mw(t, 13) > ax - dw - aw - 44 - 56) t = `${t.slice(0, -2)}…`
      disc(32, y, 3.5, '#d99a1f')
      text(t, 44, y, { size: 13, color: '#c3c1bb', nb: 1 })
      text('Deny', ax, y, { size: 12.5, weight: 600, color: hd ? '#ffffff' : '#8c8a84', align: 'r', nb: 1 })
      text('Allow', ax - dw - 16, y, { size: 12.5, weight: 600, color: ha ? '#ffffff' : DS.accent, align: 'r', nb: 1 })
      hit(ax - dw - 6, y - 12, dw + 12, 24, `ndd${n.id}`, () => done(false))
      hit(ax - dw - 16 - aw - 6, y - 12, aw + 12, 24, `nda${n.id}`, () => done(true))
    } else if (r.k === 'tool') {
      // Settings, the wallpaper, the keyboard shortcuts and the theme: plain rows under Search, like the pages
      const id = `tl${r.i}`
      icon(r.it.ic, 26, y, 14, H_(id) ? '#ffffff' : '#a9a7a1', 1.4)
      text(r.it.label, 44, y, { size: 14.5, color: H_(id) ? '#ffffff' : '#c3c1bb', nb: 1 })
      if (r.it.hint) text(r.it.hint, 401 + Rr, y, { size: 11.5, color: '#55534e', align: 'r', nb: 1 })
      hit(8, y - 15, RWd, 31, id, () => {
        r.it.fn()
        dirty()
      })
    } else if (r.k === 'xgrp') {
      const open = !!st.xopen?.[r.l.key]
      icon(r.l.ic, 26, y, 14, H_(`x${r.l.key}`) ? '#ffffff' : '#a9a7a1', 1.4)
      text(r.l.label, 44, y, { size: 14.5, color: H_(`x${r.l.key}`) ? '#ffffff' : '#c3c1bb', nb: 1 })
      text(open ? '−' : '+', 402 + Rr, y, {
        size: 15,
        color: H_(`x${r.l.key}`) ? '#ffffff' : '#6f6d68',
        align: 'c',
        nb: 1,
      }) // at the end of the row
      hit(8, y - 15, RWd, 31, `x${r.l.key}`, () => toggleList(r.l.key))
    } else if (r.k === 'xitem') {
      const hv = H_(`xi${r.key}${r.it.id}`)
      if (hv && r.it.open) rect(8, y - 13, RWd, 27, '#252523', { r: 8 })
      disc(34, y, 3, r.it.on ? '#7fbf7f' : '#4a4946')
      text(r.it.name.length > 34 ? `${r.it.name.slice(0, 33)}…` : r.it.name, 48, y, {
        size: 13,
        color: r.it.open && hv ? '#efede7' : '#b9b7b1',
        raw: 1, // a name the person chose
      })
      if (r.it.open) hit(8, y - 13, RWd, 27, `xi${r.key}${r.it.id}`, () => openItem(r.key, r.it))
    } else if (r.k === 'xnew') {
      {
        const hv = H_(`xnew${r.key}`)
        icon('plus', 34, y, 12, hv ? '#f1efe9' : '#8c8a84', 1.6)
        text(newLabel(r.key), 48, y, { size: 13, color: hv ? '#efede7' : '#8c8a84' })
        hit(8, y - 13, RWd, 27, `xnew${r.key}`, () => newInChat(r.key))
      }
    } else if (r.k === 'morechat' || r.k === 'morefold') {
      // Load more and Show less: plain gold words, side by side when both apply, underlined when pointed at: no box
      const more = r.more !== false,
        what = r.k === 'morechat' ? 'chats' : 'folders',
        words = [
          more && {
            id: 'more',
            label: `Load more ${what}`,
            mark: '+',
            run: () => {
              if (r.k === 'morechat') st.smore = { ...(st.smore || {}), [r.key]: (st.smore?.[r.key] || 0) + CHAT_CAP }
              else st.fmore = (st.fmore || 0) + FOLDER_CAP
            },
          },
          r.less && {
            id: 'less',
            label: 'Show less',
            mark: '−',
            run: () => {
              if (r.k === 'morechat') st.smore = { ...(st.smore || {}), [r.key]: 0 }
              else st.fmore = 0
            },
          },
        ].filter(Boolean)
      let x = 28
      for (const w of words) {
        const id = `ml${w.id}${r.k}${r.key || ''}`,
          hv = H_(id),
          width = mw(w.label, 13, 600)
        text(w.mark, x, y, { size: 15, color: hv ? '#ffffff' : DS.accent, align: 'c', nb: 1 })
        text(w.label, x + 16, y, { size: 13, weight: 600, color: hv ? '#ffffff' : DS.accent, nb: 1 })
        if (hv) rect(x + 16, y + 9, width, 1, '#ffffff', { opacity: 0.6 })
        hit(x - 12, y - 13, width + 40, 27, id, () => {
          w.run()
          dirty()
        })
        x += width + 44
      }
    } else if (r.k === 'hint') {
      text(r.label, 30, y, { size: 12, color: '#6f6d68' })
    } else if (r.k === 'grp') {
      const pj = r.proj,
        act = r.gi === -3, // the chats being answered right now
        w0 = pj ? 18 + 20 : act ? 18 + 16 : 18
      if (act) {
        // a small spinner, like the one on a running chat row; the frame keeps drawing while any chat is being answered
        text(G.brl('comet'), 26, y, {
          size: 13,
          fam: MONO,
          color: '#e8b84a',
          align: 'c',
        })
        st.dirty = true
      }
      if (pj) icon('folder', 26, y, 14, st.proj === pj.id ? '#e8b84a' : '#9c9a94', 1.4)
      const w = text(r.label, w0, y, {
        size: 12.5,
        color: act ? '#e8b84a' : H_(`g${r.gi}`) ? '#d6d4ce' : pj && st.proj === pj.id ? '#e8b84a' : '#9c9a94',
      })
      if (r.search)
        text(String(r.search), 401 + Rr, y, { size: 12, color: '#7d7b75', align: 'r' }) // a search: how many from this folder
      else if (act) {
        // the section stays open: no fold arrow
      } else if (r.gi !== -2) {
        icon(st.gfold[r.gi] ? 'chevR' : 'chevD', w0 + w + 11, y + 1, 12, '#9c9a94', 1.6)
        hit(
          8,
          y - 13,
          w0 + w + 26,
          26,
          `g${r.gi}`,
          () => {
            st.gfold[r.gi] = !st.gfold[r.gi]
            dirty()
          },
          pj ? { ctx: () => projMenu(pj, 40, y + 14) } : undefined,
        )
      } else if (r.gi === -2) icon('pin', 18 + w + 12, y, 11, '#9c9a94', 1.4)
      if (pj) {
        const hv = H_(`pn${pj.id}`),
          hd = H_(`pm${pj.id}`)
        icon('plus', 376 + Rr, y, 15, hv ? '#ffffff' : '#a3a19b', 1.6) // 25 px from the dots, so the two never touch
        hit(
          362 + Rr,
          y - 13,
          28,
          26,
          `pn${pj.id}`,
          () => {
            projUse(pj)
            startChat()
          },
          { tip: `New chat in ${pj.name}` },
        )
        icon('dots', 401 + Rr, y, 18, hd ? '#ffffff' : '#a3a19b', 1.4, true)
        hit(390 + Rr, y - 13, 26, 26, `pm${pj.id}`, () => projMenu(pj, Math.min(215, V.SBW - 205), y + 14))
      } else if (r.gi === 1 && !r.search) {
        // the chats that belong to no folder: a + for a new chat, like each folder has
        const hv = H_('pnchats')
        icon('plus', 401 + Rr, y, 15, hv ? '#ffffff' : '#a3a19b', 1.6)
        hit(388 + Rr, y - 13, 28, 26, 'pnchats', () => startChat(), { tip: 'New chat' })
      }
    } else if (r.k === 'recent') {
      drawRecent(r, y, Rr, RWd)
    } else {
      const c = r.c,
        sel = c.id === st.sel && st.view === 'chat',
        hov = H_(`r${c.id}`) || H_(`k${c.id}`) || H_(`f${c.id}`),
        dragging = st.dragConv && st.dragConv.id === c.id && st.dragConv.on
      hit(8, y - 15, RWd, 31, `r${c.id}`, () => select(c.id), {
        ctx: () => convMenu(c.id, Math.min(215, V.SBW - 205), y + 14),
        rowDrag: c.id,
      })
      const x = 18 + (c.indent || 0) * 20
      if (st.kb === 'rename' && st.ren && st.ren.id === c.id) {
        rect(x - 6, y - 12, 370 + Rr, 25, '#262625', { r: 6, stroke: '#6a6965' })
        editText(st.ren.text, x, y, { size: 14.5, color: '#f1efe9', active: true, maxW: 350 + Rr })
        hit(8, y - 15, 360 + Rr, 31, 'ren', () => {}, { kb: 'rename', cur: 'text' })
        return
      }
      let title = c.title
      // the title stops before whatever sits on the right (its age, the pin, the folding arrow, the dots), measured, not guessed
      const rightEdge = 401 + Rr - 2,
        reserve = Math.max(36, (LIVE && c.ts && !c.kids ? mw(ago(c.ts), 12) : 0) + 22) + (c.kids ? 26 : 0) + 12,
        maxT = rightEdge - (x + 26) - reserve
      while (mw(title, 14.5) > maxT && title.length > 3) title = title.slice(0, -1)
      if (title !== c.title) title = `${title.trimEnd()}…`
      {
        const kc = {
          schedule: ['clock', '#d99a1f'],
          group: ['users', '#8c8a84'],
          sub: ['branch', '#8c8a84'],
          routine: ['play', '#d99a1f'],
        }[c.kind] || ['chat', '#8c8a84']
        if (LIVE && (RUNNING.has(c.id) || (c.kids && V.convs.some((k) => k.parent === c.id && RUNNING.has(k.id)))))
          text(G.brl('helix'), x + 7, y, {
            size: 14,
            fam: MONO,
            color: '#e8b84a',
            align: 'c',
          })
        else icon(kc[0], x + 7, y, 14, sel ? DS.accent : hov ? '#cfcdc7' : kc[1], 1.5) // a chat, a routine, a group, a sub-agent: each its own icon
      }
      // what was searched for, marked where it is found in the title (each word, in any order)
      const shown = title.toLowerCase(),
        spans = []
      for (const word of st.search.trim().toLowerCase().split(/\s+/).filter(Boolean))
        for (let at = shown.indexOf(word); at >= 0; at = shown.indexOf(word, at + word.length))
          spans.push([at, at + word.length])
      spans
        .sort((a, b) => a[0] - b[0])
        .reduce((done, s) => {
          const last = done.at(-1)
          if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
          else done.push([...s])
          return done
        }, [])
        .forEach(([a, b]) => {
          markRect(x + 26 + mw(title.slice(0, a), 14.5), y, mw(title.slice(a, b), 14.5), 14.5)
        })
      const w = text(title, x + 26, y, {
        color: dragging ? '#8c8a84' : sel ? DS.accent : hov ? '#ffffff' : '#bdbbb5',
        weight: sel ? 600 : 400,
        raw: 1, // the chat's title is the person's own
      })
      const ds = LIVE && !hov ? chatState(c.id, st.notes, RUNNING) : ''
      const gap = ds ? 12 : 0 // the dot takes the right edge; the age or the pin moves left of it
      if (ds) {
        const [col, op] = dotLook(ds)
        disc(399 + Rr, y, 2.6, col, op)
        if (ds === 'work') dirty() // it breathes: keep drawing
      }
      if (c.pin && !hov && !sel) icon('pin', 401 + Rr - gap, y, 12, '#8c8a84', 1.4)
      else if (LIVE && c.ts && !hov && !sel && !c.kids)
        text(ago(c.ts), 401 + Rr - gap, y + 1, { size: 12, color: '#7d7b75', align: 'r' })
      if (c.kids) {
        // after the title (which starts at x + 26): a chevron and how many sub-chats are under it, so a folded parent says what it holds
        const cx = x + 26 + w + 12,
          n = String(c.kids),
          on2 = H_(`f${c.id}`) ? '#f1efe9' : '#a9a7a1'
        icon(st.fold[c.id] ? 'chevR' : 'chevD', cx, y + 1, 12, on2, 1.6)
        text(n, cx + 10, y + 1, { size: 11.5, color: on2 })
        hit(cx - 10, y - 12, 30 + mw(n, 11.5), 24, `f${c.id}`, () => {
          st.fold[c.id] = !st.fold[c.id]
          dirty()
        })
      }
      if (sel || hov) {
        icon('dots', 401 + Rr, y, 18, '#cfcdc7', 1.4, true)
        hit(384 + Rr, y - 13, 30, 26, `k${c.id}`, () => convMenu(c.id, Math.min(215, V.SBW - 205), y + 14))
      }
    }
  })
  // drag-to-reorder ghost + drop line
  if (st.dragConv?.on) {
    const dc = conv(st.dragConv.id),
      my = st.mouse[1]
    if (dc) {
      const tgt = dropTarget(my)
      if (tgt) rect(14, tgt.y - 1, RWd - 12, 2, '#e8b84a', { r: 1 })
      rect(8, my - 15, RWd, 31, '#2d2c2a', { r: 8, opacity: 0.92, stroke: '#e8b84a' })
      text(dc.title, 18, my, { color: '#f1efe9' })
    }
  }
  setClip(0, V.H)
  const vh = SB - 56
  if (st.sideMax > 0) {
    const th = Math.max(30, (vh * vh) / (vh + st.sideMax))
    sbar(V.SBW - 5, 56, vh, th, st.sideSc / st.sideMax, 'side', DS.accent) // against the right edge: the room is on its left, none is left empty on its right
  }
  V.OY = V.H - 1164
  if (!LIVE) {
    const up = H_('upd')
    rect(8, 1090, 403 + Rr, 32, up ? '#313130' : '#2a2a28', { r: 8 })
    text('Update available', 18, 1105, { weight: 500, color: '#efede7' })
    icon('arrow', 405 + Rr, 1105, 14, '#cfcdc7', 1.6)
    hit(8, 1090, 403 + Rr, 32, 'upd', () => toast('You are on the latest build of this demo'))
  } else drawUpdateRow(Rr)

  // the last row of the sidebar is Settings
  icon('gear', 26, 1141, 14, H_('usr') ? '#ffffff' : '#a9a7a1', 1.4)
  text('Settings', 44, 1140, { size: 14.5, color: H_('usr') ? '#ffffff' : '#c3c1bb', nb: 1 })
  text('Ctrl ,', 401 + Rr, 1141, { size: 11.5, color: '#55534e', align: 'r', nb: 1 })
  hit(8, 1126, 403 + Rr, 30, 'usr', () => {
    st.menu = null
    goPage('Settings')
    dirty()
  })

  V.OY = 0
}

function dropTarget(my) {
  const rows = (st.sideRows || []).filter((r) => r.id !== st.dragConv?.id)
  if (!rows.length) return null
  let best = rows[0],
    bd = 1e9
  rows.forEach((r) => {
    const d = Math.abs(r.y - 15 - my)
    if (d < bd) {
      bd = d
      best = r
    }
    const d2 = Math.abs(r.y + 15 - my)
    if (d2 < bd) {
      bd = d2
      best = { ...r, after: true, y: r.y + 16 }
    }
  })
  if (!best.after) best = { ...best, y: best.y - 15 }
  return best
}

export function dropConv(id, my) {
  const tgt = dropTarget(my),
    c = conv(id)
  if (!tgt || !c) return
  V.convs = V.convs.filter((x) => x !== c)
  let i = V.convs.findIndex((x) => x.id === tgt.id)
  if (i < 0) i = V.convs.length
  if (tgt.after) i++
  const t = conv(tgt.id)
  if (t) {
    c.g = t.g
    c.parent = t.parent
    c.indent = t.indent
  }
  V.convs.splice(i, 0, c)
  V.persist()
}

/* ---------- pages (Artifacts / Plugins / Settings) ---------- */

export function artArt(g, w, h, a) {
  const grd = g.createLinearGradient(0, 0, w, h)
  grd.addColorStop(0, T(a.c))
  grd.addColorStop(1, T('#2a2a28'))
  g.fillStyle = grd
  g.beginPath()
  g.roundRect(0, 0, w, h, 9)
  g.fill()
  g.fillStyle = 'rgba(255,255,255,0.88)'
  g.strokeStyle = 'rgba(255,255,255,0.7)'
  g.lineWidth = 2
  if (a.kind === 'Deck') {
    g.beginPath()
    g.roundRect(w * 0.18, h * 0.2, w * 0.64, h * 0.6, 6)
    g.fill()
    g.fillStyle = 'rgba(0,0,0,0.28)'
    g.fillRect(w * 0.26, h * 0.32, w * 0.3, 6)
    g.fillRect(w * 0.26, h * 0.46, w * 0.46, 4)
    g.fillRect(w * 0.26, h * 0.56, w * 0.38, 4)
  } else if (a.kind === 'Dashboard') {
    ;[0.3, 0.55, 0.4, 0.75, 0.6].forEach((v, i) => {
      g.fillRect(w * (0.16 + i * 0.14), h * (0.8 - v * 0.6), w * 0.09, h * v * 0.6)
    })
  } else if (a.kind === 'Doc') {
    g.fillRect(w * 0.3, h * 0.2, w * 0.4, 7)
    ;[0.34, 0.44, 0.54, 0.64].forEach((y, i) => {
      g.fillRect(w * 0.3, h * y, w * (i === 3 ? 0.24 : 0.4), 4)
    })
  } else {
    g.beginPath()
    g.roundRect(w * 0.14, h * 0.18, w * 0.72, h * 0.64, 7)
    g.stroke()
    g.fillRect(w * 0.14, h * 0.18, w * 0.72, 14)
    g.fillRect(w * 0.22, h * 0.42, w * 0.3, 5)
    g.fillRect(w * 0.22, h * 0.54, w * 0.5, 4)
    g.fillRect(w * 0.22, h * 0.64, w * 0.22, 4)
  }
}

/* ---------- wallpaper picker + settings section ---------- */
export const cap = (s) => s[0].toUpperCase() + s.slice(1)

Object.assign(G, { cap })
