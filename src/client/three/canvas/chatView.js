import { paceStep, STREAM_CPS } from '../../../shared/reading-pace.js'
import { settled } from '../../../shared/stream-md.js'
import { AGENT_T, BLK } from './agentBlocks.js'
import { approvalCard } from './approvalCard.js'
import { dirty, H_, msgsOf, RUNNING, st } from './appState.js'
import { rtlX } from './bidi.js'
import { changesCard } from './changesCard.js'
import { copyText, setTab, toast } from './chatActions.js'
import { chatBlocks, dropWaiting } from './chatBlocks.js'
import { drawFollow } from './chatGuide.js'
import { drawThumb, isImg } from './chatImages.js'
import { dayDivider } from './chatMin.js'
import { bsHas, drawMd, startEdit } from './composerAndMarkdown.js'
import { justCopied } from './copyFeedback.js'
import { disc, mw, rect, text, USER_INK } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { actionsWidth, msgNotch } from './msgNotch.js'
import { payloadOf } from './payloads.js'
import { anim, COL, DS, SANS, setClip } from './renderCore.js'
import { reply, send } from './sendAndReply.js'
import { G, V } from './shared.js'
import { shortModel, stampOf } from './stamp.js'
import { liveLine } from './statusLive.js'
import { thoughtLine, thoughtTail } from './thoughtBlock.js'
import { headlineOf, manyToolsLine, toolFailed, toolPanel } from './toolPanel.js'
import { replyStatus, runSummary } from './toolRunLine.js'
import { toolsGroupBlock } from './toolsGroup.js'
import { toolSummary } from './toolWords.js'
import { lastUser, mx, paraLine, reflow, wrap } from './uiControls.js'

function flow(blocks, c) {
  const X = mx(640),
    full = V.CW >= 736,
    CWc = V.TW + 20
  let bottom = c,
    g0 = null
  let gOrd = 0,
    tail = 0 // room under the last message for its notch, so the last message can be scrolled fully into view
  let notch = null // the actions of the message that ends this group: drawn on the group's lower edge once the group is closed
  const closeG = () => {
    if (g0 !== null && !V.dry) {
      const gh = Math.max(44, bottom + 14 - g0),
        gh2 = notch ? gh + 28 : gh // the card carries its actions inside, at its foot
      const bm = rect(X - 16, g0, V.TW + 32, gh2, '#1d1c1b', { r: 10 })
      if (bm) bm.renderOrder = gOrd - 0.5
      if (notch) msgNotch(X, g0 + gh - 2, notch.items, { near: !!st.hover?.startsWith(notch.gid), inside: true })
      if (notch?.ts) text(stampOf(notch.ts), X + V.TW - 4, g0 + gh + 12, { size: 11.5, color: '#8c8a84', align: 'r' }) // when it was written, at the right of the foot
    }
    if (g0 !== null && notch) tail = 66 // the card's lower edge (14) and the notch that hangs from it (26), with a little air (counted in the measuring pass too)
    notch = null
    g0 = null
  }
  for (const b of blocks) {
    if (b.id && st.hide[b.id]) {
      if (b.id === 'card') c += 15
      continue
    }
    if (b.when && !bsHas(b.when)) continue
    if (AGENT_T.includes(b.t)) {
      if (g0 === null) {
        g0 = c - 20
        gOrd = V.order
      }
    } else closeG()
    if (b.t === 'earlier') {
      const lab = `Show ${Math.min(40, b.n)} earlier messages  ·  ${b.n} hidden`,
        id = 'earlier'
      text(lab, X + V.TW / 2, c, { size: 13, weight: 500, color: H_(id) ? '#ffffff' : '#a3a19b', align: 'c' })
      hit(X + V.TW / 2 - mw(lab, 13, 500) / 2 - 12, c - 14, mw(lab, 13, 500) + 24, 28, id, () => {
        st.chatShow[st.sel] = (st.chatShow[st.sel] || 40) + 40
        dirty()
      })
      bottom = c + 10
      c += 40
    } else if (b.t === 'divider') {
      // a hairline either side of the day, and the day itself in a small pill: no bar across the chat
      // the day as a small word at the left, a thin line after it: no pill
      dayDivider(X, c, V.TW, b.label)
      bottom = c + 10
      c += 34
    } else if (b.t === 'user') {
      if (V.dry) st.navItems.push({ y: c - 17, k: 'u', t: (b.text || '').slice(0, 70) })
      const imgs = (b.refs || []).filter(isImg),
        imgNames = new Set(imgs.map((r) => r.name)),
        TWm = Math.min(560, V.TW * 0.82),
        // a message with line breaks or markdown (headings, lists, code, bold…) is shown formatted, the way a reply is; a plain line is just wrapped
        isMd = !!b.text && /\n|^#{1,6}\s|\*\*|`|^\s*([-*+]|\d+[.)])\s|^>\s/m.test(b.text),
        lines0 = isMd ? [] : wrap(b.text || ' ', TWm, 15),
        mdH = isMd ? mdHeight(b.text, TWm) : 0,
        // a long message shows its first lines and a "View more" under them
        LIM = isMd ? 200 : 8 * 22,
        full = isMd ? mdH : lines0.length * 22,
        long = !!b.text && full > LIM + 44,
        open = b.idx != null && !!st.uExp?.[b.idx],
        lines = long && !open && !isMd ? lines0.slice(0, 8) : lines0,
        textH = !b.text ? 0 : isMd ? (long && !open ? LIM : mdH) : lines.length * 22,
        moreH = long ? 30 : 0,
        files = (b.files || []).filter((n) => !imgNames.has(n) || !imgs.length),
        R_ = X + V.TW,
        // pictures sit above the words: one big one, or small ones three to a row
        itw = imgs.length === 1 ? 200 : 112,
        ith = imgs.length === 1 ? 140 : 88,
        iper = imgs.length === 1 ? 1 : 3,
        irows = Math.ceil(imgs.length / iper),
        imgH = imgs.length ? irows * (ith + 8) + 2 : 0
      let w = imgs.length ? Math.min(iper, imgs.length) * (itw + 8) - 8 : 0
      if (isMd) w = Math.max(w, TWm)
      lines.forEach((l) => {
        w = Math.max(w, mw(l, 15))
      })
      files.forEach((f) => {
        w = Math.max(w, mw(f, 13) + 30)
      })
      const stamp = b.waiting ? 'Waiting' : stampOf(b.ts),
        notchW = actionsWidth(
          b.idx != null ? ['copy', 'pencil', 'layers'] : b.waiting ? ['copy', 'x', 'layers'] : ['copy', 'layers'],
        ),
        bw = Math.max(w + 36, notchW + 36 + (stamp ? mw(stamp, 11.5) + 20 : 0), stamp ? mw(stamp, 11.5) + 36 : 0),
        bh =
          textH +
          moreH +
          files.length * 26 +
          50 + // the words' own padding above, the row of actions and the time (one line, 30 px) and a little under it: the row sits close to the words
          (imgs.length ? imgH + (b.text || files.length ? 0 : -8) : 0),
        top = c - 17,
        gid = `m:${b.idx == null ? `s${Math.round(c)}` : b.idx}:`,
        hov = b.idx != null && st.hover?.startsWith(gid)
      if (b.idx != null) hit(R_ - bw - 12, top, bw + 12, bh + 34, `${gid}z`, () => {}, { cur: 'default' })
      rect(R_ - bw, top, bw, bh, b.waiting ? '#242321' : '#2d2c2a', { r: 8 })
      imgs.forEach((im, i) => {
        const col = i % iper,
          row = Math.floor(i / iper)
        drawThumb(im, R_ - bw + 18 + col * (itw + 8), top + 12 + row * (ith + 8), itw, ith, `${gid}i${i}`, 9)
      })
      if (b.text && isMd) {
        const y0 = top + 12 + imgH
        if (long && !open) setClip(Math.max(top - 48, st.chatVis?.[0] ?? 0), y0 + LIM, 26) // the end of what is shown fades out, and never above the top of the chat (it was drawn over the title)
        drawMd(b.text, R_ - bw + 18, top + 22 + imgH, TWm)
        if (long && !open) setClip(st.chatVis?.[0] ?? 0, st.chatVis?.[1] ?? V.H, 14)
      } else if (b.text)
        lines.forEach((l, i) => {
          text(l, rtlX(l, R_ - bw + 18, R_ - 18, mw(l, 15)), top + 22 + imgH + i * 22, USER_INK)
        })
      if (long) {
        const my = top + 22 + imgH + textH + 8,
          mid = `${gid}t`,
          mh = H_(mid)
        text(open ? 'View less' : 'View more', R_ - bw + 18, my + 6, {
          size: 13,
          weight: 500,
          color: mh ? '#ffffff' : '#a3a19b',
        })
        icon(
          open ? 'chevU' : 'chevD',
          R_ - bw + 18 + mw(open ? 'View less' : 'View more', 13, 500) + 12,
          my + 7,
          11,
          mh ? '#ffffff' : '#a3a19b',
          1.7,
        )
        if (b.idx != null)
          hit(R_ - bw + 8, my - 8, mw('View more', 13, 500) + 44, 28, mid, () => {
            st.uExp = { ...st.uExp, [b.idx]: !open }
            dirty()
          })
      }
      files.forEach((f, i) => {
        const fy = top + 11 + imgH + textH + moreH + 13 + i * 26
        icon('clip', R_ - bw + 26, fy, 14, '#a3a19b', 1.4)
        text(f, R_ - bw + 40, fy, { size: 13, color: '#c9c7c1', raw: 1 })
      })
      if (stamp)
        text(stamp, R_ - 16, top + bh - 14, { size: 11.5, color: b.waiting ? '#d99a1f' : '#8c8a84', align: 'r' })
      {
        const items = [
          { ic: justCopied(`${gid}c`) ? 'check' : 'copy', id: `${gid}c`, fn: () => copyText(b.text) },
          ...(b.waiting ? [{ ic: 'x', id: `${gid}d`, fn: () => dropWaiting(b.waiting) }] : []),
          ...(b.idx != null ? [{ ic: 'pencil', id: `${gid}e`, fn: () => startEdit(b.idx) }] : []),
          { ic: 'layers', id: `${gid}x`, fn: () => G.chatPanel('context') }, // show the context: what this chat carries and how Zod works on it
        ]
        // the notch grows from the bubble's lower edge, inside its width, always there and quiet; the time is in the bubble
        msgNotch(R_ - bw + 18, top + bh - 28, items, { near: !!hov, inside: true })
      }
      bottom = top + bh + 4
      c = top + bh + 4 + 22 // the actions are inside the bubble: a small gap (8px) to the next message
    } else if (b.t === 'assistant') {
      if (V.dry)
        st.navItems.push({
          y: c - 10,
          k: 'a',
          t: ((b.m ? b.m.t : b.text) || '')
            .replace(/[#*`>-]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 70),
        })
      const m = b.m,
        fam = st.settings.serif ? G.SERIF : SANS,
        gid = `a:${b.idx == null ? `s${Math.round(c)}` : b.idx}:`
      G.logoMark(X + 9, c, 17)
      text('Zod', X + 27, c, { size: 13, weight: 600, color: '#e3e1db' })
      const sw = m ? replyStatus(m, X + V.TW, c) : 0 // how it stands (a spinner, or a red mark when a step failed), at the far right
      text(shortModel(m?.model || st.model), X + V.TW - sw, c, { size: 12, color: '#8c8a84', align: 'r' }) // the model, top right, without its provider
      c += 30
      if (m?.plan) c = G.planInline(m, X, c) // the checklist of the reply (pinned over the chat while it works: planCard.js)
      if (m?.thinking && !m.tools?.length) {
        const lh = liveLine(m, X, c, V.TW) // the status teller: the loader, what it is doing, how long, and a chevron for the details
        const used = lh + thoughtTail(m, X, c + 24 + lh, fam)
        bottom = c + 11 + used
        c += 46 + used
        if (m.approval) {
          c = approvalCard(m, X, c - 12) // asking before it acts: the card shows even before the first words
          bottom = c - 10
        }
        continue
      }
      const full_ = m ? m.t : b.text,
        shown = m && m.shown != null ? m.shown : full_.length,
        done = shown >= full_.length && !(m?.streaming && st.busy)
      // a reply from the server is shown at a constant three times reading speed (shared/reading-pace.js): what arrives faster waits in the
      // buffer and is let out at that pace; what arrives slower is shown at once. The fraction of a letter left over each frame is carried
      // to the next, so the pace is exact, not jumpy. What piles up behind a fast model is let out within a moment (0.12 s), so the words follow its tokens
      if (m?.smooth && m.shown < m.t.length) {
        const t = performance.now(),
          dt = Math.min(0.05, (t - (m.shT || t)) / 1000),
          step = paceStep(m.acc, dt, Math.max(STREAM_CPS, (m.t.length - m.shown) / 0.12))
        m.shT = t
        m.acc = step.acc
        m.shown = Math.min(m.t.length, m.shown + step.n)
        m.typedAt = t
        dirty()
      } else if (m?.smooth) {
        m.shT = 0
        m.acc = 0
      }
      if (m?.streaming && st.busy) dirty() // the cursor keeps blinking while the reply is still coming
      // each call is drawn where it happened in the reply (its `at`), so the words and the work read in order; an older chat without `at` keeps the one group above the text
      const sgid0 = m?.mid ? `a:${m.mid}:` : m?.ts ? `a:${m.ts}:` : gid
      const inline = !!m?.tools?.length && m.tools.every((t) => Number.isInteger(t.at))
      if (!inline && (m?.tools?.length || m?.steps?.length)) {
        const tl0 = m.tools || [],
          // the reply's own id, not its place on the screen: a place changes with every tool that lands and the open/shut state was lost (it flickered)
          sgid = m.mid ? `a:${m.mid}:` : m.ts ? `a:${m.ts}:` : gid,
          skey = `${st.sel}|${sgid}`,
          // open or shut is remembered here, not on the message: the message objects are rebuilt whenever the chat is read again,
          // and a panel that was opened used to close again a few seconds later
          mine = st.stepOpen?.[skey],
          open = mine != null ? mine : m.stepsOpen != null ? !!m.stepsOpen : st.settings.openDetails === true, // the tools are folded by default (a click opens them); the setting opens them straight away
          sid = `${sgid}st`
        icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, '#8c8a84', 1.6)
        const nT = tl0.length || m.steps.length,
          nBad = tl0.filter(toolFailed).length,
          tl = tl0.length ? headlineOf(tl0) : `Used ${nT} ${nT === 1 ? 'tool' : 'tools'}`
        text(tl, X + 20, c, { size: 12.5, color: nBad ? '#f0a9a4' : H_(sid) ? '#d3d1cb' : '#8c8a84' })
        hit(X, c - 11, mw(tl, 12.5) + 30, 22, sid, () => {
          st.stepOpen ||= {}
          st.stepOpen[skey] = !open
          dirty()
        })
        if (m.versions && m.versions.length > 1) {
          const n = m.versions.length,
            lab = `${(m.vi || 0) + 1} / ${n}`,
            rx = X + V.TW
          text('›', rx, c, { size: 15, color: H_(`${sid}n`) ? '#ffffff' : '#a3a19b', align: 'r' })
          hit(rx - 16, c - 11, 20, 22, `${sid}n`, () => {
            m.vi = ((m.vi || 0) + 1) % n
            m.t = m.versions[m.vi]
            m.shown = m.t.length
            dirty()
          })
          text(lab, rx - 22, c, { size: 12, color: '#8c8a84', align: 'r' })
          const lw = mw(lab, 12)
          text('‹', rx - 28 - lw, c, { size: 15, color: H_(`${sid}p`) ? '#ffffff' : '#a3a19b', align: 'r' })
          hit(rx - 44 - lw, c - 11, 20, 22, `${sid}p`, () => {
            m.vi = ((m.vi || 0) - 1 + n) % n
            m.t = m.versions[m.vi]
            m.shown = m.t.length
            dirty()
          })
        }
        c += 24
        if (open) {
          if (tl0.length) {
            c = toolPanel(tl0, X, V.TW, c - 12, `${sgid}tc`) + 16
          } else {
            m.steps.forEach((sp) => {
              icon('checkc', X + 12, c + 2, 13, '#4ec27a', 1.5)
              text(sp, X + 30, c, { size: 12.5, color: '#a3a19b' })
              c += 22
            })
            c += 6
          }
        }
      }
      c = thoughtLine(m, X, c, fam) // what the model thought, one quiet line that opens
      c = approvalCard(m, X, c) // something waiting for the person's OK
      const mdMode = done ? 0 : performance.now() - (m?.typedAt || 0) < 350 ? 2 : 1
      const draw = (txt, y, caret = mdMode) => drawMd(done ? txt : settled(txt), X, y, V.TW, fam, caret) // while it streams, a half-arrived list or heading marker is held back: it would flicker
      // a reply with a great many tool calls (a long working session: a hundred or more) drew a hundred open panels, the chat became tens of
      // thousands of lines tall and took most of a second to draw every frame, which froze the window. It shows the words and ONE line that
      // sums the calls; a click opens the whole list (remembered like the other opened panels).
      const many = inline && m.tools.length > 24,
        bigKey = `${sgid0}many`,
        bigOpen = many && (st.toolOpen[bigKey] != null ? !!st.toolOpen[bigKey] : st.settings.openDetails === true) // the summary line opens the whole list when the setting says so; a click still flips it
      let res
      if (inline) {
        const part = full_.slice(0, shown)
        const cuts = [...new Set(m.tools.map((t) => Math.min(t.at, part.length)))].sort((a, b) => a - b)
        let from = 0
        res = { bottom: c, c }
        for (const [k, cut] of [...cuts.entries(), [cuts.length, part.length]]) {
          const lead = part.slice(from, cut)
          if (lead.trim()) res = draw(lead, c, cut === part.length ? mdMode : 0) // the cursor rides the last piece only: one before a tool call is finished, and drew a cursor after every paragraph
          if (lead.trim()) c = res.c
          from = cut
          const group = m.tools.filter((t) => Math.min(t.at, part.length) === cut)
          if (k < cuts.length && group.length && cut <= part.length) {
            if (V.dry) st.navItems.push({ y: c, k: 't', t: toolSummary(group) }) // the reply's calls are stops on the message ruler too
            c = toolsGroupBlock(many, bigOpen, group, X, c, `${sgid0}tg${k}`, `${sgid0}tc${k}`) // a folded line per group of calls; a click opens its panel
          }
        }
        if (many) {
          c = manyToolsLine(m, X, c, bigKey, bigOpen) // one quiet line under the panels: Show opens them all, Hide folds them again (always drawn, so an open list can be closed)
          res = { ...res, bottom: Math.max(res.bottom || c, c), c }
        }
        if (!res.bottom || res.bottom < c) res = { ...res, bottom: c, c }
      } else res = draw(full_.slice(0, shown), c)
      bottom = res.bottom
      c = res.c
      if (m && !done && b.last && RUNNING.has(st.sel)) {
        const lh = liveLine(m, X, c + 6, V.TW) // a reply still working says what it is doing, under what it has so far
        bottom = c + 22 + lh
        c += 30 + lh
      }
      const chg = m && done ? changesCard(m, X, many ? res.bottom - 12 : res.bottom, V.TW) : 0 // the files this reply changed, right under its words (changesCard.js)
      if (chg) res = { ...res, bottom: res.bottom + chg }
      // who decided and who wrote it: one quiet line under the words (a long run's), not a block above them
      const who = m && done && m.tools?.length >= 3 ? runSummary(m, X, res.bottom + 10, V.TW) : 0
      if (who) res = { ...res, bottom: res.bottom + who + 10 }
      if (m && done) {
        const act = (ic) => ({
          ic: ic === 'copy' && justCopied(gid + ic) ? 'check' : ic,
          id: gid + ic,
          on: (ic === 'up' && m.fb === 'up') || (ic === 'down' && m.fb === 'down'),
          fn: (_ix, _iy) => {
            if (ic === 'copy') copyText(m.t)
            else if (ic === 'list') G.showPayload(m)
            else if (ic === 'layers') G.chatPanel('context')
            else if (ic === 'retry') {
              const l = msgsOf(st.sel),
                at = l.indexOf(m)
              let u = ''
              for (let q = at - 1; q >= 0; q--)
                if (l[q].r === 'u') {
                  u = l[q].t
                  break
                }
              reply(st.sel, u || lastUser(st.sel), m)
            } else {
              m.fb = m.fb === ic ? null : ic
              V.persist()
              toast(m.fb ? 'Thanks for the feedback' : 'Feedback removed')
            }
          },
        })
        notch = { gid, items: ['copy', 'up', 'down', 'retry', 'layers', ...(payloadOf(m) ? ['list'] : [])].map(act) }
        notch.ts = b.ts || m.ts
        bottom = res.bottom + 4
        c = bottom + 56 // the card carries its actions: it reaches 58px below `bottom`, then a small gap (8px) to the next message
        if (b.last && m.follow?.length) {
          const fy = drawFollow(m.follow, X, c + 4, gid)
          bottom = fy + 15
          c = bottom + 56 // as without chips: the card's lower edge and its notch hang under `bottom`, and a message that follows (a waiting one) starts below them, not inside them
        }
      }
      c = Math.max(c + 10, bottom + 40) // a reply still working has no actions row, but its card still reaches 14px below `bottom`: the next message starts under it
    } else if (b.t === 'muted') {
      text(b.text, X, c, { size: 15, color: COL.mute })
      bottom = c + 11
      c += b.gap || 40
    } else if (b.t === 'tool') {
      const id = `tool${Math.round(c)}`
      const tw = text(b.text, X, c, { size: 15, color: H_(id) ? COL.body : COL.mute })
      icon('chevR', X + tw + 14, c + 1, 12, COL.mute, 1.6)
      hit(X, c - 12, tw + 30, 24, id, () => {
        if (b.open) {
          setTab(
            Math.max(
              0,
              DATA.tabs.findIndex((t) => t[1] === b.open),
            ),
          )
        } else toast(b.toast || b.text)
      })
      if (b.extra && V.CW >= 560) {
        ;['term', 'file', 'diff'].forEach((ic, i) => {
          const xx = X + V.TW - 3 * 34 + i * 34
          rect(xx, c - 12, 28, 24, '#262625', { r: 7, stroke: '#3b3b39' })
          icon(ic, xx + 14, c, 14, '#a3a19b', 1.3)
        })
        text(b.extra, X + V.TW - 3 * 34 - 10, c + 1, { size: 13, color: COL.mute, align: 'r' })
      }
      bottom = c + 11
      c += b.gap || 37
    } else if (b.t === 'p') {
      const lines = full ? b.lines : reflow(b.lines, V.TW)
      lines.forEach((l, i) => {
        paraLine(l, X, c + i * 21, 15, undefined, V.TW)
      })
      bottom = c + (lines.length - 1) * 21 + 11
      c += (lines.length - 1) * 21 + (b.gap || 32)
    } else if (b.t === 'bullets') {
      b.items.forEach((item0, n) => {
        const item = full ? item0 : reflow(item0, V.TW - 34)
        disc(X + 13, c, 2.2, '#bdbbb5')
        item.forEach((l, i) => {
          paraLine(l, X + 34, c + i * 21)
        })
        bottom = c + (item.length - 1) * 21 + 11
        c += (item.length - 1) * 21 + (n === b.items.length - 1 ? 43 : 25)
      })
    } else if (BLK[b.t]) {
      if (V.dry && ['approval', 'choice', 'alert', 'form', 'toolcall', 'plan'].includes(b.t))
        st.navItems.push({
          y: c - 8,
          k: 'b',
          lv: b.level || (b.t === 'approval' ? (b.risk === 'medium' ? 'warning' : 'info') : null),
          label: {
            approval: 'Approval',
            choice: 'Question',
            alert: 'Notice',
            form: 'Question',
            toolcall: 'Tool',
            plan: 'Plan',
          }[b.t],
          t: b.title || b.q || b.name || '',
        })
      const r = BLK[b.t](b, X, c)
      bottom = r.bottom
      c = r.c
    } else if (b.t === 'card') {
      const top = c - 5,
        cx0 = X - 10,
        L = cx0 + 16
      const rl = full ? b.recap : wrap(b.recap.join(' '), CWc - 48, 14),
        n = rl.length,
        qy = top + 25 + (n - 1) * 20 + 36
      let bx = L,
        by = qy + 26
      const btns = []
      b.buttons.forEach((bt, i) => {
        const tw = mw(bt.label, 14.5, 500),
          w = 9 + tw + (bt.kbd ? 8 + 46 + 4 : 9)
        if (bx + w > cx0 + CWc - 16 && bx > L) {
          bx = L
          by += 37
        }
        btns.push({ bt, i, tw, w, x: bx, y: by })
        bx += w + 12
      })
      const h = by - top + 29 + 16
      rect(cx0, top, CWc, h, '#202020', { r: 12, stroke: '#2a2a28' })
      rl.forEach((l, i) => {
        text(l, L, top + 25 + i * 20, { size: 14, color: '#c9c7c1' })
      })
      text(b.question, L, qy, { size: 14.5, color: '#e3e1db' })
      btns.forEach(({ bt, i, tw, w, x, y }) => {
        const id = `bt${i}`,
          hv = H_(id)
        if (bt.primary) rect(x, y, w, 29, hv ? '#ffffff' : '#efede7', { r: 8 })
        else rect(x, y, w, 29, hv ? '#2e2e2c' : '#242423', { r: 8, stroke: '#454543' })
        text(bt.label, x + 9, y + 15, {
          size: 14.5,
          color: bt.primary ? '#1f1f1e' : '#dedcd6',
          weight: bt.primary ? 500 : 400,
        })
        if (bt.kbd) {
          rect(x + 9 + tw + 8, y + 6, 25, 17, '#efede7', { r: 4, stroke: '#bdbbb4' })
          text(bt.kbd[0], x + 9 + tw + 20.5, y + 14.5, { size: 10.5, color: '#55534e', align: 'c' })
          rect(x + 9 + tw + 36, y + 6, 18, 17, '#efede7', { r: 4, stroke: '#bdbbb4' })
          icon('enter', x + 9 + tw + 45, y + 14.5, 11, '#55534e', 1.6)
        }
        hit(x, y, w, 29, id, () => {
          st.hide.card = true
          send(bt.label)
        })
      })
      icon('x', cx0 + CWc - 17, top + 26, 16, H_('cx') ? '#f1efe9' : '#c3c1bb', 1.5)
      hit(cx0 + CWc - 31, top + 12, 28, 28, 'cx', () => {
        st.hide.card = true
        dirty()
      })
      bottom = top + h
      c = top + h + 41 + 5
    } else if (b.t === 'feedback') {
      const top = c - 5,
        fx0 = X - 10,
        two = CWc < 520,
        fh = two ? 88 : 58
      rect(fx0, top, CWc, fh, '#222221', { r: 12, stroke: '#2f2f2d' })
      if (st.fbDone) text('Thanks for the feedback.', fx0 + 16, top + fh / 2, { size: 14.5, color: '#e3e1db' })
      else {
        text(b.question, fx0 + 16, two ? top + 26 : top + 29, { size: 14.5, color: '#e3e1db' })
        const tot = b.options.reduce((q, l) => q + mw(l, 13) + 14, -14)
        let ox = two ? fx0 + 16 : fx0 + CWc - 50 - tot
        const oy = two ? top + 62 : top + 30
        b.options.forEach((l) => {
          const w = text(l, ox, oy, { size: 13, color: H_(`fb${l}`) ? '#ffffff' : '#c3c1bb' })
          hit(ox - 6, oy - 14, w + 14, 28, `fb${l}`, () => {
            st.fbDone = true
            dirty()
            setTimeout(() => {
              st.hide.feedback = true
              dirty()
            }, 1600)
          })
          ox += w + (two ? 26 : 14)
        })
        icon('x', fx0 + CWc - 16, top + 29, 14, H_('fbx') ? '#f1efe9' : '#c3c1bb', 1.5)
        hit(fx0 + CWc - 28, top + 17, 24, 24, 'fbx', () => {
          st.hide.feedback = true
          dirty()
        })
      }
      bottom = top + fh
      c = top + fh + 30 + 11
    }
  }
  tail = 0
  closeG()
  return { c, bottom: bottom + tail }
}

// the handle on the chat's right edge (drag: narrower or wider; double-click: back): a pill with a grip, always there; a line shows the edge when pointed at
function widthHandle() {
  if (V.dry || V.SPLIT || !st.cg) return
  const x = st.cg.R + 4,
    id = 'chatw',
    dg = st.drag?.k === 'chatw',
    on = H_(id) || dg,
    k = anim('chatwk', on ? 1 : 0, 14),
    cy = Math.round(V.H / 2 - 40),
    col = dg ? DS.accent : on ? '#f1efe9' : '#b9b7b1'
  if (k > 0.02) rect(x + 6, 44, 2, V.H - 88, dg ? DS.accent : '#e3e1db', { opacity: 0.4 * k })
  rect(x + 2, cy - 22, 7, 44, '#2d2c2a', { r: 3.5, opacity: 0.45 + 0.5 * k })
  for (let r = 0; r < 3; r++) disc(x + 5.5, cy - 8 + r * 8, 1.4, col)
  if (dg) text(`${Math.round(st.chatW || 767)} px`, x + 22, cy, { size: 12, weight: 700, color: DS.accent })
  hit(x - 6, cy - 60, 26, 120, id, () => {}, {
    drag: 'chatw',
    cbar: { w0: Number(st.chatW) || 767 },
    cur: 'col-resize',
    dbl: () => {
      st.chatW = 767
      dirty()
    },
  })
}

/** how tall a message of markdown comes out when drawn (measured, not drawn) */
function mdHeight(src, width) {
  const dry = V.dry
  V.dry = true
  const r = drawMd(src, 0, 0, width)
  V.dry = dry
  return Math.max(24, Math.round(r.bottom + 6))
}

export function drawChat(y0) {
  widthHandle()
  const blocks = chatBlocks()
  if (!blocks.length) return y0
  return flow(blocks, y0 + 19).bottom
}

/* ---------- sidebar ---------- */
/* a loading list: quiet grey bars with a light that travels across them, so an empty list never looks broken */
function skeletonRows(x, y, w, n = 6, h = 58) {
  const t = performance.now() / 1400
  for (let i = 0; i < n; i++) {
    const ry = y + i * h,
      pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 - i * 0.55),
      a = 0.045 + 0.05 * pulse
    disc(x + 18, ry + h / 2, 14, '#ffffff', a)
    rect(x + 50, ry + h / 2 - 15, Math.min(220, w * 0.34) * (0.7 + (0.3 * ((i * 37) % 10)) / 10), 10, '#ffffff', {
      r: 5,
      opacity: a,
    })
    rect(x + 50, ry + h / 2 + 4, Math.min(380, w * 0.55) * (0.6 + (0.4 * ((i * 53) % 10)) / 10), 8, '#ffffff', {
      r: 4,
      opacity: a * 0.7,
    })
    rect(x, ry + h - 1, w, 1, '#ffffff', { opacity: 0.04 })
  }
  st.dirty = true
  return n * h
}
/* The Ask bar: the main composer's look (dark, animated mark, a round send button, an aura while you type) for every place that talks to Zod. */

Object.assign(G, { skeletonRows })
