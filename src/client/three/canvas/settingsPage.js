import { APPS } from './appCatalog.js'
import { dirty, H_, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { setSidebar } from './chatActions.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { imgPlane } from './markdownParser.js'
import { MONO, mixHex, SANS, setClip } from './renderCore.js'
import { confirmAct, GOLD, SERIF } from './settingsNetwork.js'
import { G, V } from './shared.js'
import { clamp, pill, slider, toggle, wrap } from './uiControls.js'
import { wall } from './wallpaper.js'

function setRow(r, x, y, w, id) {
  const S = st.settings
  if (r.t === 'sub') {
    text(r.l, x, y + 26, { size: 11, weight: 600, color: '#8c8a84' })
    rect(x, y + 42, w, 1, '#33322f')
    return 52
  }
  if (r.t === 'preview') {
    const narrow = w < 560,
      pw = narrow ? w : 300,
      ph = Math.round(pw * 0.56),
      h = narrow ? ph + 78 : ph + 36
    if (wall.t[1]) imgPlane({ tex: wall.t[1], w: wall.s[1][0], h: wall.s[1][1] }, x, y + 18, pw, ph, 12)
    else {
      rect(x, y + 18, pw, ph, '#2a2a28', { r: 12 })
      text(wall.loading ? 'Loading…' : 'No wallpaper yet', x + pw / 2, y + 18 + ph / 2, {
        size: 13,
        color: '#8c8a84',
        align: 'c',
      })
    }
    const bx = narrow ? x : x + pw + 24,
      by = narrow ? y + ph + 52 : y + 18
    if (!narrow) {
      text(wall.name ? wall.name.replace(/[-_]/g, ' ') : 'Current wallpaper', bx, by + 14, {
        size: 15,
        weight: 600,
        color: '#f1efe9',
      })
      text(wall.url ? 'from WallWidgy' : 'Browse to pick one', bx, by + 36, { size: 13, color: '#8c8a84' })
    }
    const row2 = narrow ? by : by + 68
    pill(bx, row2, 104, 'Browse', true, `${id}b`, G.openWall, 32)
    if (!narrow)
      pill(
        bx + 114,
        row2,
        84,
        S.wallOn ? 'Hide' : 'Show',
        false,
        `${id}h`,
        () => {
          S.wallOn = !S.wallOn
          V.persist()
          dirty()
        },
        32,
      )
    rect(x, y + h, w, 1, '#2a2a28')
    return h + 1
  }
  // ---- control width first, so the label can wrap beside it
  let cw = 40
  if (r.t === 'seg') cw = r.opts.reduce((a, o) => a + mw(o[1], 12.5, 500) + 22, 0)
  else if (r.t === 'select') cw = clamp(mw(String(r.get()), 13) + 44 + (r.swatch ? 50 : 0), 150, Math.min(380, w * 0.5))
  else if (r.t === 'input')
    cw = 0 // a text field goes under its label and description, across the row, so a long description never squeezes it
  else if (r.t === 'slider') cw = 250
  else if (r.t === 'cards') cw = 244
  else if (r.t === 'button') cw = mw(r.label, 13.5, 500) + 34
  else if (r.t === 'info') cw = 0
  // a picker whose label is too long to sit beside it goes under the label and its description instead
  // (a row whose control leaves too little room for its words — a phone — also puts the control under them: text is never drawn under a control)
  const stack =
    (r.t === 'select' && mw(r.l, 15) > w - cw - 44) ||
    ((r.t === 'select' || r.t === 'seg') && (mw(r.l, 15) > w - cw - 44 || w - cw - 36 < 150))
  if (stack && r.t === 'select') cw = Math.min(w, 420)
  const lw = stack ? w : Math.max(140, w - cw - 36),
    dl = r.d ? (r.t === 'info' ? wrap(r.d, w, 13, MONO) : wrap(r.d, lw, 12.5)) : [],
    hb = Math.max(r.t === 'cards' ? 124 : 70, 34 + dl.length * 18 + 18) + (r.t === 'input' || stack ? 46 : 0)
  let h = hb
  const ry = stack ? y + hb - 24 : y + hb / 2,
    rx = stack ? x + cw : x + w
  text(r.l, x, y + 28, { size: 15, color: '#e3e1db' })
  if (r.t !== 'info')
    dl.forEach((l, i) => {
      text(l, x, y + 49 + i * 18, { size: 12.5, color: '#8c8a84' })
    })
  if (r.t === 'toggle')
    toggle(rx - 34, ry, !!r.get(), id, () => {
      r.set(!r.get())
      dirty()
    })
  else if (r.t === 'seg') {
    rect(rx - cw, ry - 14, cw, 28, '#262625', { r: 7, stroke: '#454543' })
    let sx = rx - cw
    r.opts.forEach(([v, lab], i) => {
      const sw = mw(lab, 12.5, 500) + 22,
        on = r.get() === v,
        sid = `${id}s${i}`
      if (on) rect(sx + 1, ry - 13, sw - 2, 26, '#3a3a38', { r: 6 })
      else if (H_(sid)) rect(sx + 1, ry - 13, sw - 2, 26, '#2d2d2b', { r: 6 })
      text(lab, sx + sw / 2, ry, { size: 12.5, weight: 500, color: on ? '#f1efe9' : '#a3a19b', align: 'c' })
      hit(sx, ry - 14, sw, 28, sid, () => {
        r.set(v)
        dirty()
      })
      sx += sw
    })
  } else if (r.t === 'select') {
    rect(rx - cw, ry - 17, cw, 34, H_(id) ? '#2d2d2b' : '#262625', { r: 8, stroke: '#454543' })
    let s = String(r.get())
    while (mw(s, 13) > cw - 40 && s.length > 3) s = s.slice(0, -2)
    const cs = r.swatch?.(String(r.get()))
    if (cs) for (const [k, c] of cs.dots.entries()) disc(rx - cw + 16 + k * 13, ry, 5, c)
    text(s + (s !== String(r.get()) ? '…' : ''), rx - cw + (cs ? 62 : 12), ry, { size: 13, color: '#e3e1db' })
    const open = st.setOpen === id
    icon(open ? 'chevU' : 'chevD', rx - 16, ry + 1, 13, '#a3a19b', 1.6)
    hit(rx - cw, ry - 17, cw, 34, id, () => {
      st.setOpen = open ? null : id
      st.setQ = ''
      st.setSc = 0
      st.setBox = null
      if (!open && (r.custom || r.opts.length > 6)) {
        st.kb = 'field'
        st.field = { obj: st, key: 'setQ' }
        G.focusSink()
      }
      dirty()
    })
    if (open) {
      const cols = r.wide ? 1 : w >= 540 ? 3 : 2,
        ow = (w - 8 * (cols - 1)) / cols,
        cur = String(r.get()),
        srch = r.custom || r.opts.length > 6,
        q = (st.setQ || '').toLowerCase(),
        found = r.opts.filter((o) => !q || String(o).toLowerCase().includes(q)),
        own = r.custom && st.setQ && !r.opts.includes(st.setQ) ? [st.setQ] : [], // a name that is not in the list can be used as typed
        list = own.concat(r.cap ? found.slice(0, r.cap) : found),
        more = r.cap && found.length > r.cap ? found.length - r.cap : 0,
        RH = r.swatch ? 40 : r.wide ? 28 : 36, // the long single-column lists (models) are plain rows, no boxes
        rowsN = Math.ceil(list.length / cols),
        box = r.swatch ? Math.min(Math.max(1, rowsN) * RH, 360) : 0, // a long picker is a box of fixed height that scrolls inside
        maxSc = box ? Math.max(0, rowsN * RH - box) : 0,
        sh = srch ? 46 : 0
      st.setOptRow = r
      if (box) {
        st.setSc = clamp(st.setSc || 0, 0, maxSc)
        st.setBox = { id, maxSc }
      }
      const top0 = y + hb + sh,
        sc0 = box ? st.setSc : 0
      if (box) {
        rect(x, top0 - 2, w, box + 4, '#1f1e1c', { r: 9, stroke: '#2f2e2b' })
        hit(x, top0, w, box, `${id}box`, () => {})
      }
      if (srch) {
        const fy = y + hb,
          foc = st.kb === 'field' && st.field && st.field.key === 'setQ'
        rect(x, fy, w, 34, '#1f1e1c', { r: 8, stroke: foc ? '#6a6965' : '#2f2e2b' })
        icon('search', x + 20, fy + 18, 14, '#8c8a84', 1.5)
        if (st.setQ) {
          editText(st.setQ, x + 40, fy + 18, { size: 13.5, color: '#efede7', active: foc, maxW: w - 80 })
          icon('x', x + w - 20, fy + 18, 12, H_(`${id}qx`) ? '#fff' : '#8c8a84', 1.6)
          hit(x + w - 34, fy + 4, 28, 28, `${id}qx`, () => {
            st.setQ = ''
            dirty()
          })
        } else {
          text(`Search ${r.l.toLowerCase()}…`, x + 40 + caretSlot(foc), fy + 18, { size: 13.5, color: '#807e78' })
          if (foc) shapeshifter(x + 41, fy + 18, 18, '', 13.5)
        }
        hit(
          x + 4,
          fy,
          w - 44,
          36,
          `${id}q`,
          () => {
            st.kb = 'field'
            st.field = { obj: st, key: 'setQ' }
            G.focusSink()
          },
          { kb: 'field', cur: 'text' },
        )
      }
      if (box && !V.dry) setClip(top0 + V.OY, top0 + V.OY + box, 0)
      list.forEach((o, i) => {
        const col = i % cols,
          rw = Math.floor(i / cols),
          ox = x + col * (ow + 8),
          oy = top0 + rw * RH - sc0,
          bh = RH - (r.wide ? 2 : 4),
          on = o === cur,
          oid = `${id}o${i}`
        if (box && (oy + bh < top0 || oy > top0 + box)) return
        const sw = r.swatch?.(o)
        if (sw) {
          if (on || H_(oid)) rect(ox, oy, ow, bh, on ? '#33322f' : '#2a2927', { r: 7 })
          // a tiny picture of the theme: its page, its side bar, a line of text, its main button and two accents
          const tx = ox + 10,
            ty = oy + bh / 2 - 12
          rect(tx, ty, 42, 24, sw.bg, { r: 5, stroke: mixHex(sw.bg, sw.fg, 0.3) })
          rect(tx + 1, ty + 1, 11, 22, sw.side, { r: 4 })
          rect(tx + 16, ty + 6, 18, 3, mixHex(sw.bg, sw.fg, 0.75), { r: 1.5 })
          rect(tx + 16, ty + 12, 12, 3, mixHex(sw.bg, sw.fg, 0.4), { r: 1.5 })
          rect(tx + 16, ty + 17, 14, 4, sw.dots[0], { r: 2 })
          disc(tx + 36, ty + 18, 2.5, sw.dots[1])
          disc(tx + 36, ty + 6, 2.5, sw.dots[2])
          text(o, ox + 64, oy + bh / 2, { size: 13, weight: on ? 600 : 400, color: on ? '#f4f2ec' : '#cfcdc7' })
          text(sw.mode, ox + ow - (on ? 38 : 14), oy + bh / 2, { size: 11, color: '#7d7b75', align: 'r' })
          if (on) icon('check', ox + ow - 18, oy + bh / 2, 13, GOLD, 2)
          hit(ox, oy, ow, bh, oid, () => {
            r.set(o)
            st.setOpen = null
            st.kb = null
            dirty()
          })
          return
        }
        if (!r.wide || on || H_(oid))
          rect(ox, oy, ow, bh, on ? '#33322f' : H_(oid) ? '#2d2c2a' : '#262625', {
            r: r.wide ? 7 : 9,
            ...(r.wide ? {} : { stroke: on ? GOLD : '#34332f' }),
          })
        let t = r.custom && o === st.setQ && !r.opts.includes(o) ? `Use “${o}”` : o
        while (mw(t, 13) > ow - 46 && t.length > 3) t = t.slice(0, -2)
        text(t + (t !== o ? '…' : ''), ox + 14, oy + bh / 2, { size: 13, color: on ? '#f4f2ec' : '#cfcdc7' })
        if (on) icon('check', ox + ow - 16, oy + bh / 2, 13, GOLD, 2)
        hit(ox, oy, ow, bh, oid, () => {
          r.set(o)
          st.setOpen = null
          st.kb = null
          dirty()
        })
      })
      if (box) {
        if (!V.dry) setClip(50, V.H - 10, 16)
        if (maxSc > 0) rect(x + w - 6, top0 + 4 + (sc0 / maxSc) * (box - 48), 3, 40, '#5a5955', { r: 1.5 })
      }
      if (!list.length) text('No matches', x + w / 2, y + hb + sh + 22, { size: 13, color: '#8c8a84', align: 'c' })
      if (more)
        text(`${more} more: keep typing to narrow the list`, x + 14, y + hb + sh + rowsN * RH + 12, {
          size: 12,
          color: '#8c8a84',
        })
      h = hb + sh + (box || Math.max(1, rowsN) * RH) + (more ? 28 : 0) + 10
    }
  } else if (r.t === 'input') {
    const foc = st.kb === 'field' && st.field && st.field.key === r.key,
      v = String(S[r.key] || ''),
      iw = Math.min(w, 460),
      iy = y + hb - 34
    rect(x, iy + 13, iw, foc ? 2 : 1, foc ? '#e8b84a' : '#3a3a38') // a line to type on, not a box (the way the app's own questions take an answer)
    st.reveal ||= {}
    const eyeId = `sp${r.key}e`,
      shown = !!st.reveal[eyeId]
    if (r.secret) {
      // the eye at the right end of a key or password line shows its characters or hides them again
      icon(shown ? 'eyeOff' : 'eye', x + iw - 12, iy, 15, H_(eyeId) ? '#f1efe9' : '#8c8a84', 1.5)
      hit(x + iw - 24, iy - 14, 24, 28, eyeId, () => {
        st.reveal[eyeId] = !shown
        dirty()
      })
    }
    if (v)
      editText(v, x + 2, iy, {
        size: 13,
        color: '#efede7',
        active: foc,
        maxW: iw - 8 - (r.secret ? 26 : 0),
        secret: !!r.secret && !shown,
      })
    else if (r.secret && st.keySaved) {
      // the key is kept on this computer, not in this window: say so instead of showing an empty box
      const dots = '••••••••••••••••'
      text(dots, x + 2 + caretSlot(foc), iy, { size: 13, color: '#efede7' })
      text('saved · paste a new one to replace', x + 14 + mw(dots, 13), iy, {
        size: 11.5,
        color: '#6f6d68',
      })
      if (foc) shapeshifter(x + 2, iy, 18, '', 13)
    } else {
      let ph = r.ph || ''
      while (mw(ph, 13) > iw - 8 && ph.length > 4) ph = `${ph.slice(0, -2)}…`
      text(ph, x + 2 + caretSlot(foc), iy, { size: 13, color: '#7d7b75' })
      if (foc) shapeshifter(x + 2, iy, 18, '', 13)
    }
    hit(
      x,
      iy - 18,
      iw,
      36,
      id,
      () => {
        st.field = { obj: S, key: r.key }
      },
      { kb: 'field', cur: 'text' },
    )
  } else if (r.t === 'slider') {
    const v = r.get(),
      lab = r.unit ? Math.round(v) + r.unit : `${Math.round(v * 100)}%`
    text(lab, rx, ry, { size: 13, color: '#8c8a84', align: 'r' })
    slider(rx - 62 - 170, ry, 170, v, r.min, r.max, id, r.key, r.obj, r.step)
  } else if (r.t === 'cards') {
    ;[
      ['sans', 'Sans-serif', SANS],
      ['serif', 'Serif', SERIF],
    ].forEach(([k, lab, fam], i) => {
      const cx2 = rx - 244 + i * 134,
        on = r.get() === k,
        cid = `${id}c${i}`
      rect(cx2, ry - 52, 110, 74, on ? '#2a2a28' : '#262625', {
        r: 10,
        stroke: on ? GOLD : H_(cid) ? '#6a6965' : '#454543',
      })
      text('Aa', cx2 + 55, ry - 15, { size: 26, color: '#f1efe9', fam, align: 'c' })
      if (on) icon('check', cx2 + 55 - mw(lab, 12) / 2 - 9, ry + 36, 11, GOLD, 2)
      text(lab, cx2 + 55 + (on ? 6 : 0), ry + 36, { size: 12, color: on ? '#f1efe9' : '#a3a19b', align: 'c' })
      hit(cx2, ry - 52, 110, 96, cid, () => {
        r.set(k)
        dirty()
      })
    })
  } else if (r.t === 'button') {
    const ask = r.key && st.confirm && st.confirm.key === r.key && performance.now() - st.confirm.t < 4000,
      lab = ask ? 'Click to confirm' : r.label,
      bw = Math.max(cw, mw(lab, 13.5, 500) + 34),
      hv = H_(id)
    // a word, not a box: quiet, white and underlined under the pointer, red for what destroys something
    const ink = hv ? '#ffffff' : r.danger ? (ask ? '#e5534b' : '#c0605a') : '#b9b7b1',
      tw = mw(lab, 13.5, 500)
    text(lab, rx, ry, { size: 13.5, weight: 500, color: ink, align: 'r' })
    if (hv || ask) rect(rx - tw, ry + 10, tw, 1, ink, { opacity: 0.6 })
    hit(rx - bw, ry - 17, bw, 34, id, () => {
      if (r.key) confirmAct(r.key, r.fn)
      else r.fn()
    })
  } else if (r.t === 'info')
    wrap(r.d || '', w, 13, MONO).forEach((l, i) => {
      text(l, x, y + 49 + i * 18, { size: 13, fam: MONO, color: '#d3d1cb' })
    })
  rect(x, y + h, w, 1, '#2a2a28')
  return h + 1
}

Object.assign(DATA, {
  user: Object.assign(DATA.user, { email: 'sheri@zod.app' }),
  version: 'v1.0.0',
  lasts: [
    'Run started',
    'Ran the script with no model: 7 changes. Result: {"changesCount":0,"csvLink":"Download…',
    'Health check passed: 3 connectors reachable',
    'Summary ready · 4 items need you',
    'Nothing to report',
    'Waiting on a reply from the Atlassian connector',
  ],
  tries: [
    'in:chats is:pinned',
    'in:chats after:7d over:3 limit:5',
    'in:routines',
    'in:pages',
    'in:tools fs',
    'in:chats archive | do:pin',
  ],
  scopes: [
    ['chats', 'Chats', 'chat'],
    ['notifications', 'Notifications', 'bell'],
    ['routines', 'Routines', 'clock'],
    ['connectors', 'Connectors', 'plug'],
    ['settings', 'Settings', 'gear'],
    ['actions', 'Actions', 'zap'],
    ['pages', 'Pages', 'box'],
  ],
})

st.q = ''

st.fpSc = 0

st.fpMax = 0

st.qscope = {}

st.qscope = {}

DATA.scopes.forEach((s) => {
  st.qscope[s[0]] = true
})

const FULLONLY = () => isFull() && !V.SPLIT

export const isFull = () => !!APPS[st.view] || st.view === 'Search'

/** Search is the sidebar's own box: the list below it narrows to the chats that match, like the chat list itself. */
export function openSearch(q) {
  st.menu = null
  st.modal = null
  if (!st.sidebar) setSidebar(true)
  st.searching = true
  st.search = q || ''
  st.kb = 'search'
  G.focusSink()
  dirty()
}

Object.assign(G, { FULLONLY, isFull, openSearch, setRow })
