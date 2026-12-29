import { fuzzyIdx } from '../../../shared/fuzzy.js'
import { conv, dirty, H_, msgsOf, st } from './appState.js'
import { flip, runsRtl } from './bidi.js'
import { caretSlot, drawInputLines, shapeshifter } from './caret.js'
import { copyText, LIVE, pickRealFiles, stopStream } from './chatActions.js'
import { attRowH, drawAttRow, drawMdImage } from './chatImages.js'
import { COPIED_GREEN, justCopied } from './copyFeedback.js'
import { disc, font, midY, mw, noteText, plane, rect, text } from './drawPrimitives.js'
import { DATA, hit, I, icon } from './hitRegions.js'
import { codeSegs, mdBlocks } from './markdownParser.js'
import { listLayout } from './mdList.js'
import { mentionItems } from './mentions.js'
import { composerHint } from './msgNotch.js'
import { pickBackdrop, pickRows, takeSugg } from './pickEngine.js'
import { AN, anim, MONO, SANS, store, T } from './renderCore.js'
import { send } from './sendAndReply.js'
import { settingsBlock } from './settingsBlock.js'
import { G, V } from './shared.js'
import { drawStatus, statusFor } from './statusLive.js'
import { sentence } from './statusWords.js'
import { drawScrollTable } from './tableStack.js'
import { wrapSpans } from './textOps.js'
export function codeLine(line, x, y) {
  if (V.dry || !line) return
  const cz = 12.5 * ((st.settings.codeFont || 13) / 13),
    w = Math.ceil(mw(line, cz, 400, MONO)) + 4,
    h = Math.ceil(cz * 1.45)
  noteText(line, x + 1, y, h, (n) => mw(line.slice(0, n), cz, 400, MONO))
  plane(
    `cl|${line}|${cz}`,
    w,
    h,
    (g) => {
      g.font = font(cz, 400, MONO)
      g.textBaseline = 'middle'
      let cx_ = 1
      codeSegs(line).forEach(([t, col]) => {
        g.fillStyle = T(col)
        g.fillText(t, cx_, midY(h))
        cx_ += g.measureText(t).width
      })
    },
    x,
    y - h / 2,
  )
}

function drawCode(b, X, c, width) {
  const sr = G.panelBlock?.(b, X, c, width) || (b.lang === 'zod-settings' && settingsBlock(b, X, c, width))
  if (sr) return sr
  const cwid = mw('M', 12.5, 400, MONO),
    maxCh = Math.max(10, Math.floor((width - 28) / cwid)),
    lines = []
  b.text.split('\n').forEach((l) => {
    if (!l.length) lines.push('')
    for (let i = 0; i < l.length; i += maxCh) lines.push(l.slice(i, i + maxCh))
  })
  const top = c - 12,
    h = 38 + lines.length * 19 + 10,
    id = `cc${Math.round(top)}`
  rect(X, top, width, h, '#1b1b1a', { r: 10, stroke: '#33332f' })
  rect(X + 1, top + 1, width - 2, 30, '#222221', { r: 9 })
  text(b.lang || 'text', X + 14, top + 16, { size: 11.5, fam: MONO, color: '#8c8a84' })
  const cw_ = 64
  if (H_(id)) rect(X + width - cw_ - 8, top + 5, cw_, 22, '#33332f', { r: 6 })
  const did = justCopied(id)
  icon(did ? 'check' : 'copy', X + width - cw_ + 6, top + 16, 12, did ? COPIED_GREEN : '#a3a19b', did ? 1.8 : 1.3)
  text(did ? 'Copied' : 'Copy', X + width - cw_ + 18, top + 16, { size: 11.5, color: did ? COPIED_GREEN : '#a3a19b' })
  hit(X + width - cw_ - 8, top + 5, cw_, 22, id, () => copyText(b.text))
  lines.forEach((l, i) => {
    codeLine(l, X + 14, top + 49 + i * 19)
  })
  return { c: top + h + 8 + 12, bottom: top + h }
}

export function drawMd(src, X, c0, width, fam, caret) {
  const wasNoFade = V.noFade
  V.noFade = !!caret // a reply still being written: its lines change with every word, so they are not faded in
  const FSc = (st.settings.uiFont || 15) / 15,
    B = 15 * FSc,
    blocks = mdBlocks(src),
    LH = Math.round(23 * FSc)
  let c = c0,
    bottom = c0 + 11,
    lastX = X,
    lastY = c0
  const lines = (runsArr, w, size) => G.reflow([runsArr], w, size, fam)
  // `w` is the width of the box the lines sit in: a right-to-left line is laid against its right edge
  const put = (ls, x, size, lh, w = width) => {
    ls.forEach((l, i) => {
      G.paraLine(l, x, c + i * lh, size, fam, w)
    })
    const n = ls.length,
      lc = c + (n - 1) * lh
    if (n) {
      lastX = x + ls[n - 1].reduce((a, t) => a + G.runW(t, size, fam), 0)
      lastY = lc
    }
    return lc
  }
  blocks.forEach((b, bi) => {
    if (b.t === 'p') {
      const lc = put(lines(b.runs, width, B), X, B, LH)
      bottom = lc + LH / 2
      c = lc + LH + 8
    } else if (b.t === 'h') {
      const size = [0, 21, 18, 16][b.lvl] * FSc,
        lh = Math.round(size * 1.4)
      if (bi) c += 6
      const lc = put(lines(b.runs, width, size), X, size, lh)
      bottom = lc + lh / 2
      c = lc + lh + 6
    } else if (b.t === 'ul' || b.t === 'ol') {
      const lay = listLayout(b)
      b.items.forEach((it, k) => {
        const { ind, ordered, n, dotR, dotColor } = lay[k]
        const ls = lines(it, width - 30 - ind, B),
          rtl = flip(runsRtl(it)) // a right-to-left item has its marker on the right
        if (!ordered) disc(rtl ? X + width - 9 - ind : X + 9 + ind, c, dotR, dotColor)
        else text(`${n}.`, rtl ? X + width - ind : X + 20 + ind, c, { size: 14.5, color: '#a3a19b', align: 'r' })
        const lc = put(ls, rtl ? X : X + 28 + ind, 15, LH, width - 30 - ind)
        bottom = lc + LH / 2
        c = lc + LH + 3
      })
      c += 5
    } else if (b.t === 'img') {
      const r = drawMdImage(b, X, c, bi)
      bottom = r.bottom
      c = r.c
    } else if (b.t === 'quote') {
      const ls = lines(b.runs, width - 20, B),
        top = c - 12,
        lc0 = c + (ls.length - 1) * LH
      const qr = flip(runsRtl(b.runs)) // the bar of a right-to-left quote is on the right
      rect(qr ? X + width - 3 : X, top, 3, lc0 - c + 24, '#6a6965', { r: 1.5 })
      const lc = put(ls, qr ? X : X + 18, B, LH, width - 20)
      bottom = lc + LH / 2
      c = lc + LH + 8
    } else if (b.t === 'code') {
      const r = drawCode(b, X, c, width)
      bottom = r.bottom
      c = r.c
      lastX = X
      lastY = r.bottom - 14
    } else if (b.t === 'table') {
      const n = b.head.length,
        pad = 10,
        size = 13.5
      // each column is as wide as its content needs: its longest cell on one line when the table fits, else the room is shared out
      // between the columns in proportion to what each can still give up (never narrower than its longest word)
      const runW = (rs, f) =>
        (rs || []).reduce((t, r) => t + mw(r.t || '', size, r.k === 'b' ? 600 : 400) * (r.k === 'code' ? 1.08 : f), 0)
      const natural = b.head.map((_, ci) => Math.max(...[b.head, ...b.rows].map((r) => runW(r[ci], 1))) + pad * 2 + 2)
      const least = b.head.map(
        (_, ci) =>
          Math.max(
            ...[b.head, ...b.rows].map((r) =>
              Math.max(
                0,
                ...(r[ci] || []).flatMap((x) => String(x.t || '').split(/\s+/)).map((w) => mw(w, size, 600) * 1.08),
              ),
            ),
          ) +
          pad * 2 +
          2,
      )
      const sum = (a) => a.reduce((x, y) => x + y, 0)
      if (sum(least) > width) {
        const r = drawScrollTable(b, X, c, width, lines, fam, natural, least) // too narrow for every column: it scrolls sideways
        bottom = r.bottom
        c = r.c
      } else {
        let ws
        if (sum(natural) <= width) {
          const extra = (width - sum(natural)) / n // the leftover is shared evenly so the table still spans the reply
          ws = natural.map((w) => w + extra)
        } else {
          const room = Math.max(0, width - sum(least)),
            give = sum(natural.map((w, i) => Math.max(0, w - least[i]))) || 1
          ws = natural.map((w, i) => least[i] + (room * Math.max(0, w - least[i])) / give)
        }
        const xs = ws.map((_, i) => sum(ws.slice(0, i)))
        let top = c - 14
        rect(X, top, width, 1, '#3b3b39')
        ;[b.head, ...b.rows].forEach((r, ri) => {
          const cells = b.head.map((_, ci) => lines(r[ci] || [], ws[ci] - pad * 2, size))
          const hh = Math.max(...cells.map((ls) => ls.length)) * 19 + 14
          if (ri === 0) rect(X, top, width, hh, '#242322')
          cells.forEach((ls, ci) => {
            ls.forEach((l, k) => {
              G.paraLine(l, X + xs[ci] + pad, top + 16 + k * 19, size, fam)
            })
          })
          rect(X, top + hh, width, 1, '#3b3b39')
          top += hh
        })
        bottom = top
        c = top + 22
      }
    } else if (b.t === 'hr') {
      rect(X, c, width, 1, '#3b3b39')
      c += 22
      bottom = c
    }
  })
  // the typing cursor at the end of a reply that is still being written: solid while letters are coming, blinking in the pauses
  // the cursor of a reply being written, the same shapeshifter as everywhere else
  if (caret) shapeshifter(lastX + 3, lastY, 16, '', 15, 'reply')
  if (caret) V.workSpot = [lastX + V.OX, lastY + V.OY + V.PGY, performance.now()] // where the AI is writing: Morph goes there to work
  V.noFade = wasNoFade
  return { c, bottom }
}

/* ---------- composer geometry + multi-line input ---------- */
const wrapSp = (s, maxW) => wrapSpans(s, maxW, (t) => mw(t, 15))
const wrapInput = (s, maxW) => wrapSp(s, maxW).map((l) => l.t)

// the routine that last spoke (a status), for the band above the message box; and every routine that is on, for the slash commands
const routinesOn = () => {
  const m = G.CX?.folders
  return m && !m.safe ? (m.routines || []).filter((x) => x.on) : []
}
const modeOn = () => {
  const m = G.CX?.folders
  const k = routinesOn().find((x) => x.name === m?.ui?.from)
  return k && m.ui.status ? { k, status: m.ui.status } : null
}
const clipMode = (t, w) => {
  let s = String(t)
  while (s.length > 1 && mw(s, 12.5) > w) s = `${s.slice(0, -2)}…`
  return s
}
const modeBandH = () => (modeOn() ? 34 : 0)
/** every slash command: Zod's own and the ones the routines that are on answer */
export const slashAll = () =>
  DATA.slash.concat(
    routinesOn()
      .filter((k) => k.approved && !k.broken)
      .flatMap((k) => k.commands.map((c) => [`/${c}`, k.title])),
  )

/** What was typed after the / or @ that opens the list. */
const typedQuery = () => /[/@]([^\s@/]*)$/.exec(st.input)?.[1] || ''

/** The row of the / or @ list that Enter takes: the first, until the arrow keys move it (typing sends it back to the first). */
export function sgMove(by, n) {
  st.sgi = (st.sgi || 0) + by
  if (st.sgi < 0) st.sgi = n - 1
  if (st.sgi >= n) st.sgi = 0
}

export function composerSugg() {
  if (st.pick) return pickRows()
  const v = st.input
  if (st.sgq !== v) Object.assign(st, { sgq: v, sgi: 0 })
  if (!v) return []
  if (v[0] === '/' && !/\s/.test(v))
    return slashAll()
      .filter((i) => i[0].startsWith(v.toLowerCase()))
      .slice(0, 7)
      .map((i) => ({ k: 'cmd', a: i[0], b: i[1], ins: `${i[0]} ` }))
  const m = /(^|\s)@([^\s@]*)$/.exec(v)
  if (!m) return []
  const q = m[2].toLowerCase(),
    // everything that can be pointed at: the places, your chats, routines, connectors and folders
    kinds = [
      ...[
        'Settings',
        'Wallpaper',
        'Keyboard shortcuts',
        'Notifications',
        'Routines',
        'Connectors',
        'Usage',
        'Context',
        'Updates',
      ].map((t) => [t, 'place']),
      ...(st.routines || []).map((r) => [r.title, 'routine']),
      ...(G.CX?.servers || []).map((s) => [s.name || s.id, 'connector']),
      ...(st.projects || []).map((p) => [p.name, 'folder']),
      ...V.convs.filter((c) => !c.fresh && !c.panelKind).map((c) => [c.title, 'chat']),
    ]
  const head = v.slice(0, v.length - m[2].length - 1),
    one = (t, kind) => ({ k: 'ment', a: `@${t}`, b: kind, ins: `${head}@[${t}] ` })
  return [
    ...mentionItems(q).map((i) => one(i.name, i.hint ? `${i.kind} · ${i.hint}` : i.kind)), // skills, agents, files (fuzzy)
    ...kinds.filter(([t]) => t?.toLowerCase().includes(q)).map(([t, kind]) => one(t, kind)),
  ].slice(0, 9)
}

const POCKET = '#1d1c1b'
export function compGeom() {
  const cw2 = Math.max(240, V.CW + 36),
    maxIn = cw2 - 132,
    lines = wrapInput(st.input, maxIn),
    // the box grows as you type: a line more for each line written, up to about half the window's height (and it scrolls to the end of what is typed beyond that)
    maxN = Math.max(6, Math.min(18, Math.floor((V.H - 300) / 22))),
    n = Math.min(maxN, Math.max(1, lines.length)),
    h0 = 48 + (n - 1) * 22,
    sg = composerSugg(),
    extra = sg.length ? sg.length * 30 + 12 : 0,
    h = h0 + extra,
    bottom = V.H - 12 - (G.BAR_H || 30) * (AN.cstrip ? AN.cstrip.v : 0), // the bar of the folder, model and mode takes room only while the box is open: a resting box is slim, with no gap
    top = bottom - h
  const cl0 = Math.round(V.cx - st.gut / 2 - cw2 / 2)
  return { cw2, cl: cl0, R: cl0 + cw2, lines, n, h, top, bottom, maxIn, extra, sg }
}

export function startEdit(idx) {
  const m = msgsOf(st.sel)[idx]
  if (m?.r !== 'u') return
  st.edit = idx
  st.input = m.t
  st.kb = 'input'
  G.focusSink()
  dirty()
}

export const chatText = () => {
  const l = msgsOf(st.sel)
  return l.length ? l.map((m) => (m.r === 'u' ? 'You: ' : 'Zod: ') + m.t).join('\n\n') : conv(st.sel)?.title || ''
}

export function drawComposer() {
  const g = st.cg,
    { n, bottom, extra, sg } = g,
    top = g.top + extra,
    h = g.h - extra,
    foc = st.kb === 'input'
  const near = st.mouse[0] >= g.cl - 30 && st.mouse[0] <= g.R + 30 && st.mouse[1] >= g.top - 40 && !st.modal,
    open = foc || near || st.busy || st.menu || st.input || st.att.length || st.edit != null || n > 1 || sg.length,
    sk = anim('cstrip', open ? 1 : 0, 8),
    e = sk * sk * (3 - 2 * sk),
    cw2 = g.cw2,
    cl = g.cl,
    R = g.R,
    cx = (cl + R) / 2,
    rw0 = Math.min(cw2, Math.max(240, Math.ceil((mw(G.typedHint?.() || 'Message Zod', 14.5) + 110) / 40) * 40)), // the resting notch is as wide as the line it shows
    bw = Math.round(rw0 + (cw2 - rw0) * e),
    bh = Math.round(21 + (g.h - 21) * e),
    bx = Math.round(cx - bw / 2),
    by0 = bottom - bh
  {
    const nt = anim('cnt', g.top - (st.edit != null ? 34 : 0) - modeBandH() - attRowH(), 15),
      fk = anim('cfk', foc ? 1 : 0, 12),
      ny = (sk > 0.5 ? nt - 5 * fk : by0 - 12) * 1
    st.notches[2] = [bx - 18, e < 0.02 ? by0 - 12 : Math.min(by0 - 12, ny), bw + 36, V.H + 40 - Math.min(by0 - 12, ny)]
  }
  if (sk < 0.5) {
    const ga = V.GA,
      mid = by0 + bh / 2
    rect(bx, by0, bw, bh, POCKET, { r: Math.min(bh / 2, 13) })
    V.GA = ga * (1 - sk * 2)
    let hint = G.typedHint ? G.typedHint() : ''
    while (hint.length > 1 && mw(hint, 14.5) > bw - 68) hint = hint.slice(1)
    const shown = hint || 'Message Zod',
      pad = caretSlot(!hint), // the placeholder starts after the cursor, never under it
      gw = 22 + 8 + pad + mw(shown, 14.5),
      gx = Math.round(bx + (bw - gw) / 2)
    G.logoMark(gx + 10, mid, 21)
    // a typed letter is drawn at once, never faded in: a fade on every new string made the line vanish and flicker as it typed
    text(shown, gx + 32 + pad, mid, { size: 14.5, color: hint ? '#efede7' : '#a3a19b', raw: hint ? 1 : 0, nofade: 1 }) // the suggestion is the ink of typed text (the one every theme keeps readable), the placeholder a quiet grey
    shapeshifter(gx + 33 + mw(hint, 14.5), mid, 16, '', 14.5)
    V.GA = ga
    hit(bx - 20, by0 - 14, bw + 40, bh + 24, 'comp', () => {}, { kb: 'input', cur: 'text' })
    if (sk < 0.04) {
      G.spinner.visible = false
      return
    }
  }
  let ay = g.top - 8
  if (st.edit != null) {
    icon('pencil', cl + 16, ay - 14, 13, '#e8b84a', 1.4)
    text('Editing a message — sending replaces it and everything after it', cl + 32, ay - 14, {
      size: 12.5,
      color: '#d3d1cb',
    })
    icon('x', cl + cw2 - 16, ay - 14, 12, H_('ecan') ? '#f1efe9' : '#a3a19b', 1.6)
    hit(cl + cw2 - 30, ay - 26, 26, 24, 'ecan', () => {
      st.edit = null
      st.input = ''
      dirty()
    })
    ay -= 34
  }
  {
    // the routine that speaks: its name and what it says (its status), with a cross to turn it off
    const on = modeOn()
    if (on) {
      icon('list', cl + 16, ay - 14, 13, '#e8b84a', 1.4)
      text(clipMode(`${on.k.title}${on.status ? ` · ${on.status}` : ''}`, cw2 - 70), cl + 32, ay - 14, {
        size: 12.5,
        color: '#d3d1cb',
      })
      icon('x', cl + cw2 - 16, ay - 14, 12, H_('modx') ? '#f1efe9' : '#a3a19b', 1.6)
      hit(cl + cw2 - 30, ay - 26, 26, 24, 'modx', async () => {
        try {
          const j = await LIVE.folderOp('switch', on.k.name, { on: false })
          if (j?.ok) G.CX.folders = j
        } catch (_e) {
          /* the band stays */
        }
        dirty()
      })
      ay -= 34
    }
  }
  if (st.att.length) ay -= drawAttRow(cl, ay)
  rect(bx, by0, bw, bh, POCKET, { r: Math.min(bh / 2, n > 1 || extra ? 20 : 24) })
  {
    // the chat's memory, as a thin line under the box: it shows only once the memory is filling (amber from 70%, red from 90%); a press opens the context
    const used = conv(st.sel)?.ctx || 0,
      win = G.CX?.win > 0 ? G.CX.win : 128000,
      fill = used > 0 && used <= win ? used / win : 0
    if (fill >= 0.7 && e > 0.9 && !G.FULLONLY?.()) {
      rect(bx + 18, bottom + 2, bw - 36, 2, '#3a3936')
      rect(bx + 18, bottom + 2, Math.round((bw - 36) * fill), 2, fill >= 0.9 ? '#e5534b' : '#e8b84a')
      hit(bx + 18, bottom - 4, bw - 36, 12, 'cxline', () => G.chatPanel('context'), {
        tip: `Memory ${Math.round(fill * 100)}% full`,
      })
    }
  }
  G.drawComposerBar(g, sk) // under the box's own words and icons: the bar's ground is drawn now, the box's content goes on top
  const ga0 = V.GA
  V.GA = ga0 * G.clamp((sk - 0.45) * 2.2, 0, 1)
  pickBackdrop()
  if (sg.length) {
    rect(cl + 16, g.top + extra - 5, cw2 - 32, 1, '#3d3c39')
    sg.forEach((it, i) => {
      const yy = g.top + 8 + i * 30,
        id = `sg${i}`
      const lit = H_(id) || it.hot || (!st.pick && i === (st.sgi || 0))
      if (lit) rect(cl + 12, yy + 7, 2, 16, '#e8b84a') // the one that Enter takes: a thin gold mark, no box
      const fam = it.k === 'cmd' ? MONO : SANS,
        hot = fuzzyIdx(typedQuery(), it.a.slice(1)) // the letters you typed, brighter and underlined by a bold weight
      text(it.a, cl + 20, yy + 15, { size: 14, color: lit ? '#e8b84a' : '#d3d1cb', fam })
      for (const k of hot)
        text(it.a[k + 1], cl + 20 + mw(it.a.slice(0, k + 1), 14, 400, fam), yy + 15, {
          size: 14,
          weight: 700,
          color: '#ffffff',
          fam,
        })
      if (it.on) icon('check', cl + cw2 - 30, yy + 15, 14, '#4ec27a', 2)
      text(it.b, cl + 20 + Math.max(120, mw(it.a, 14, 400, it.k === 'cmd' ? MONO : SANS) + 20), yy + 15, {
        size: 13,
        color: '#8c8a84',
      })
      hit(cl + 8, yy, cw2 - 16, 30, id, () => takeSugg(it))
    })
  }
  const live = st.busy ? statusFor(st.sel) : null,
    calm = live?.phase === 'wait' // waiting for the person's OK: nothing spins, the mark breathes slowly
  if (calm) V.GA = ga0 * (0.55 + 0.45 * Math.sin(performance.now() / 650))
  if (!st.busy || calm) G.logoMark(cl + 26, bottom - 24, 17) // while the agent works the braille spinner takes the logo's place
  if (calm) {
    V.GA = ga0 * G.clamp((sk - 0.45) * 2.2, 0, 1)
    dirty()
  }
  // the paperclip opens the browser's own file chooser straight away (no menu first)
  const attachMenu = () => {
    if (LIVE) pickRealFiles()
    else st.modal = { type: 'attach' }
  }
  icon('clip', R - 66, bottom - 24, 17, H_('plus') ? '#ffffff' : '#c9c7c1', 1.4)
  hit(R - 82, bottom - 38, 28, 28, 'plus', attachMenu)
  hit(cl + 48, top, cw2 - 140, h, 'comp', () => {}, { kb: 'input', cur: 'text' })
  V.compSpot = [cl + 60, top - 4] // where Morph works when the AI is busy but not writing yet
  const hasT = !!st.input
  if (hasT) {
    drawInputLines(wrapSp(st.input, g.maxIn), cl + 50, top + 24, foc, g.n, g.maxIn)
  } else {
    // while Zod works the box says what it is doing, with a loader for that kind of work; waiting for your OK it is calm and amber (after the cursor, never under it)
    if (live)
      drawStatus({ ...live, text: sentence(live) }, cl + 50 + caretSlot(foc), top + 24, {
        size: 15,
        maxW: cw2 - 150,
        color: calm ? '#e8b84a' : '#d9b25a',
      })
    else text(composerHint(), cl + 50 + caretSlot(foc), top + 24, { size: 15, color: '#a3a19b', nofade: 1 })
    if (foc) shapeshifter(cl + 51, top + 24, 20, '', 15)
  }
  const by = bottom - 24,
    ok = st.input.trim() || st.att.length
  if (st.busy) {
    icon('stop', R - 26, by, 18, H_('stop') ? '#ffffff' : '#e8b84a', 1.5, true)
    hit(R - 42, by - 16, 32, 32, 'stop', stopStream)
  } else if (ok) {
    icon('send', R - 26, by, 19, H_('sendb') ? '#ffffff' : '#e8b84a', 2) // plain: gold when there is something to send
    hit(R - 42, by - 16, 32, 32, 'sendb', () => (st.view === 'Home' ? G.homeSend() : send(st.input)))
  } else {
    icon('send', R - 26, by, 19, '#55534e', 2)
  }
  const sy = bottom - 24
  V.GA = ga0
  G.spinner.position.set(cl + 26, -sy, 0)
  G.spinner.visible = st.busy && !calm && !st.modal && !G.FULLONLY()
}

/* =====================================================================
   AGENT BLOCKS — approvals, multiple choice, warnings, danger, plans,
   command output, diffs, progress, forms and sources. Their answers are
   kept in st.bs (saved in the browser); `when` shows a block only after
   another block has a given answer.
   ===================================================================== */
Object.assign(I, {
  info: (g) => {
    g.arc(10, 10, 7, 0, 7)
    g.moveTo(10, 9)
    g.lineTo(10, 14)
    g.moveTo(10, 6.2)
    g.lineTo(10, 6.3)
  },
  warn: (g) => {
    g.moveTo(10, 3.5)
    g.lineTo(17, 16)
    g.lineTo(3, 16)
    g.closePath()
    g.moveTo(10, 8.5)
    g.lineTo(10, 12)
    g.moveTo(10, 14)
    g.lineTo(10, 14.1)
  },
  checkc: (g) => {
    g.arc(10, 10, 7, 0, 7)
    g.moveTo(6.6, 10.2)
    g.lineTo(9, 12.6)
    g.lineTo(13.6, 7.6)
  },
  xcirc: (g) => {
    g.arc(10, 10, 7, 0, 7)
    g.moveTo(7.4, 7.4)
    g.lineTo(12.6, 12.6)
    g.moveTo(12.6, 7.4)
    g.lineTo(7.4, 12.6)
  },
  shield: (g) => {
    g.moveTo(10, 3)
    g.lineTo(16, 5.2)
    g.lineTo(16, 10)
    g.quadraticCurveTo(16, 14.6, 10, 17)
    g.quadraticCurveTo(4, 14.6, 4, 10)
    g.lineTo(4, 5.2)
    g.closePath()
  },
  lock: (g) => {
    g.roundRect(4.5, 9, 11, 8, 2)
    g.moveTo(7, 9)
    g.lineTo(7, 6.5)
    g.arc(10, 6.5, 3, Math.PI, 0)
    g.lineTo(13, 9)
  },
})

export const LV = { info: '#4f86e8', success: '#4ec27a', warning: '#f59e0b', danger: '#e5534b' }
export const LVI = { info: 'info', success: 'checkc', warning: 'warn', danger: 'xcirc' }
if (!st.bs) st.bs = store.get('bs', {})

export function bsSet(id, v) {
  st.bs[id] = v
  st.bs[`${id}:ts`] = Date.now()
  V.persist()
  dirty()
}

export const bsHas = (w) => !w || [].concat(w.v).includes(st.bs[w.id])

export const CORP = { surf: '#232322', line: '#33332f', text: '#e8e6e1', mute: '#9a9892', dim: '#6f6d68' }

export function boxF(x, top, _w, h, _danger) {
  rect(x + 2, top + 2, 2, h - 4, '#3b3b39') // no box: a thin line at the left
}

export function headline(x, top, w, label, col, right) {
  text(label, x + 20, top + 20, {
    size: 12,
    weight: 500,
    color: col === '#4f86e8' || col === LV.success ? CORP.mute : col,
  })
  if (right) text(right, x + w - 18, top + 20, { size: 11.5, color: CORP.dim, align: 'r' })
}
