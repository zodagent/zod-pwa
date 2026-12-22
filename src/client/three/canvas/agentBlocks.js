import { dirty, H_, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { setTab, toast } from './chatActions.js'
import { boxF, bsSet, CORP, headline, LV, LVI } from './composerAndMarkdown.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { fmtTime } from './markdownParser.js'
import { anim, DS, MONO, mixHex } from './renderCore.js'
import { G, V } from './shared.js'

/* a button: primary (accent), secondary (outlined), ghost (quiet), danger. All have hover, pressed, disabled and busy states. (x, y) is its top-left; returns its width. */
export function button(x, y, w, h, label, kind, id, fn, o = {}) {
  const off = !!o.off,
    busy = !!o.busy,
    live = !off && !busy,
    hv = live && H_(id),
    hk = anim(`ab${id}`, hv ? 1 : 0, 18),
    r = o.r || DS.rBtn
  /* flat and quiet: primary is a solid accent, everything else is just text that gains a soft ground on hover; danger is red text */
  if (off) {
    /* nothing drawn: the label alone, dimmed */
  } else if (kind === 'primary') {
    /* the main answer is gold words, underlined when pointed at */
    if (hk > 0.02) rect(x + 14, y + h / 2 + 9, w - 28, 1, DS.accent, { opacity: 0.8 * hk })
  } else if (kind === 'danger') {
    if (hk > 0.02) rect(x, y, w, h, DS.danger, { r, opacity: 0.14 * hk })
  } else if (kind === 'accent') {
    if (hk > 0.02) rect(x, y, w, h, DS.accent, { r, opacity: 0.12 * hk })
  } else if (hk > 0.02) rect(x, y, w, h, '#ffffff', { r, opacity: 0.07 * hk })
  const col = off
    ? '#5f5d58'
    : busy
      ? kind === 'primary'
        ? '#6b5a2c'
        : '#8c8a84'
      : kind === 'primary'
        ? mixHex(DS.accent, '#ffd877', hk)
        : kind === 'danger'
          ? mixHex('#e0625a', '#f08a85', hk)
          : kind === 'accent'
            ? mixHex(DS.accent, '#ffd877', hk)
            : mixHex('#c3c1bb', '#ffffff', hk)
  if (busy) {
    text(G.BRL[Math.floor(performance.now() / 80) % G.BRL.length], x + 16, y + h / 2, {
      size: 14,
      fam: MONO,
      color: col,
      align: 'c',
    })
    // the label here must not get the automatic spinner too (drawPrimitives.js adds one to every "Loading…" style text): this button already drew its own
    text(label, x + w / 2 + 8, y + h / 2, { size: 13, weight: 500, color: col, align: 'c', nb: 1 })
    st.dirty = true
  } else text(label, x + w / 2, y + h / 2, { size: 13, weight: 500, color: col, align: 'c' })
  if (live) hit(x, y, w, h, id, fn)
  return w
}

export function actBtn(x, y, label, kind, id, fn, off, busy) {
  const w = mw(label, 13, 500) + 28 + (busy ? 18 : 0)
  return button(x, y + 1, w, DS.hBtn, label, kind === 'ghost' ? 'secondary' : kind, id, fn, { off, busy })
}

const decided = (x0, w, by, ok, ts, id, undo) => {
  const col = ok ? LV.success : LV.danger
  icon(ok ? 'checkc' : 'xcirc', x0 + 28, by + 16, 16, col, 1.6)
  text(ok ? 'Approved' : 'Denied', x0 + 46, by + 16, { size: 13, weight: 500, color: col })
  if (ts)
    text(fmtTime(ts), x0 + 46 + mw(ok ? 'Approved' : 'Denied', 13, 500) + 10, by + 16, { size: 12, color: CORP.dim })
  const rw = mw('Change', 12.5) + 20
  text('Change', x0 + w - 18, by + 16, { size: 12.5, color: H_(id) ? '#ffffff' : CORP.mute, align: 'r' })
  hit(x0 + w - 18 - rw, by + 4, rw, 24, id, undo)
}

export const BLK = {}

BLK.alert = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    lv = b.level || 'info',
    tl = G.wrap(b.text || '', w - 70, 13),
    act = b.actions || []
  const h = act.length ? 50 + tl.length * 19 + 4 + 32 + 16 : 50 + (tl.length - 1) * 19 + 24
  rect(x0 + 4, top + 2, 2, h - 4, LV[lv], { r: 1 })
  icon(LVI[lv], x0 + 28, top + 26, 16, LV[lv], 1.7)
  text(b.title, x0 + 50, top + 26, { size: 14, weight: 600, color: CORP.text })
  tl.forEach((l, i) => {
    text(l, x0 + 50, top + 50 + i * 19, { size: 13, color: '#b9b7b1' })
  })
  let ax = x0 + 50
  const ay = top + 50 + tl.length * 19 + 4
  act.forEach((a, i) => {
    ax +=
      actBtn(ax, ay, a.label, 'ghost', `al${Math.round(top)}${i}`, () => {
        if (a.tab != null) setTab(a.tab)
        else toast(a.toast || a.label)
      }) + 8
  })
  return { bottom: top + h, c: top + h + 22 }
}

BLK.approval = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    S = st.bs[b.id],
    pending = !S,
    ackK = `${b.id}:ack`,
    ack = !!st.bs[ackK]
  const lv = b.level || (b.risk === 'high' ? 'danger' : b.risk === 'medium' ? 'warning' : 'info'),
    needAck = pending && b.confirm
  const dl = G.wrap(b.desc || '', w - 40, 13),
    code = b.code ? b.code.split('\n') : [],
    items = b.items || []
  const h =
    64 +
    dl.length * 19 +
    2 +
    (items.length ? items.length * 20 + 4 : 0) +
    (code.length ? code.length * 18 + 22 : 0) +
    (needAck ? 36 : 0) +
    32 +
    16
  boxF(x0, top, w, h, lv === 'danger')
  headline(
    x0,
    top,
    w,
    pending ? 'Approval required' : 'Approval',
    LV[lv],
    { info: 'Low risk', warning: 'Medium risk', danger: 'High risk' }[lv],
  )
  text(b.title, x0 + 20, top + 46, { size: 14.5, weight: 600, color: CORP.text })
  dl.forEach((l, i) => {
    text(l, x0 + 20, top + 70 + i * 19, { size: 13, color: '#b9b7b1' })
  })
  let y = top + 64 + dl.length * 19 + 2
  items.forEach((it, i) => {
    text('–', x0 + 24, y + 8 + i * 20, { size: 13, color: LV[lv] })
    text(it, x0 + 38, y + 8 + i * 20, { size: 12.5, fam: MONO, color: CORP.text })
  })
  if (items.length) y += items.length * 20 + 4
  if (code.length) {
    const bh = code.length * 18 + 12
    rect(x0 + 18, y + 2, w - 36, bh, '#141413', { r: 6 })
    code.forEach((l, i) => {
      text(l, x0 + 30, y + 2 + 15 + i * 18, { size: 12.5, fam: MONO, color: '#d2d0ca' })
    })
    y += bh + 10
  }
  if (needAck) {
    const id = `${b.id}ack`
    rect(x0 + 20, y + 4, 16, 16, ack ? '#e8e6e1' : '#232322', { r: 4, stroke: ack ? '#e8e6e1' : '#6a6965' })
    if (ack) icon('check', x0 + 28, y + 12, 11, '#1f1f1e', 2.4)
    text(b.confirm, x0 + 46, y + 12, { size: 13, color: CORP.text })
    hit(x0 + 18, y + 1, w - 36, 24, id, () => {
      st.bs[ackK] = !ack
      V.persist()
      dirty()
    })
    y += 36
  }
  const by = y + 2
  if (pending) {
    let bx = x0 + 18
    const off = needAck && !ack
    bx +=
      actBtn(
        bx,
        by,
        b.approve || 'Approve',
        lv === 'danger' ? 'danger' : 'primary',
        `${b.id}ok`,
        () => {
          bsSet(b.id, 'approved')
          toast('Approved')
        },
        off,
      ) + 8
    if (lv !== 'danger' && b.always !== false)
      bx +=
        actBtn(bx, by, 'Always allow', 'ghost', `${b.id}al`, () => {
          bsSet(b.id, 'approved')
          toast('Always allowed for this command')
        }) + 8
    actBtn(bx, by, b.deny || 'Deny', 'ghost', `${b.id}no`, () => {
      bsSet(b.id, 'denied')
      toast('Denied')
    })
  } else
    decided(x0, w, by, S === 'approved', st.bs[`${b.id}:ts`], `${b.id}rs`, () => {
      delete st.bs[b.id]
      delete st.bs[ackK]
      V.persist()
      dirty()
    })
  return { bottom: top + h, c: top + h + 22 }
}

BLK.choice = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    done = st.bs[b.id] != null,
    selK = `${b.id}:sel`,
    sel = st.bs[selK] != null ? st.bs[selK] : b.multi ? [] : null
  const ql = G.wrap(b.q, w - 40, 14.5),
    n = b.options.length,
    rowH = 46,
    oy = top + 46 + ql.length * 21 + 22,
    h = oy - top + n * rowH + 10 + 32 + 16
  boxF(x0, top, w, h)
  headline(
    x0,
    top,
    w,
    done ? 'Answered' : 'Input required',
    done ? LV.success : '#4f86e8',
    b.multi ? 'Select any' : 'Select one',
  )
  ql.forEach((l, i) => {
    text(l, x0 + 20, top + 46 + i * 21, { size: 14.5, weight: 600, color: CORP.text })
  })
  const isOn = (v) => (b.multi ? sel.includes(v) : sel === v)
  b.options.forEach((o, i) => {
    const ry = oy + i * rowH,
      id = `${b.id}o${i}`,
      on = isOn(o.v),
      hv = H_(id) && !done
    if (hv) rect(x0 + 14, ry + 2, w - 28, rowH - 4, '#262625', { r: 8, opacity: 0.8 })
    if (b.multi) {
      rect(x0 + 28, ry + 15, 16, 16, on ? '#e8e6e1' : '#232322', { r: 4, stroke: on ? '#e8e6e1' : '#6a6965' })
      if (on) icon('check', x0 + 36, ry + 23, 11, '#1f1f1e', 2.4)
    } else {
      disc(x0 + 36, ry + 23, 8, on ? '#e8e6e1' : '#6a6965')
      disc(x0 + 36, ry + 23, 6.8, '#232322')
      if (on) disc(x0 + 36, ry + 23, 4, '#e8e6e1')
    }
    text(o.label, x0 + 56, ry + 16, { size: 13.5, weight: 500, color: done && !on ? '#7d7b75' : CORP.text })
    if (o.desc) text(o.desc, x0 + 56, ry + 33, { size: 12, color: done && !on ? '#5f5d58' : CORP.mute })
    if (o.tag)
      text(o.tag, x0 + w - 22, ry + 23, {
        size: 12,
        weight: 500,
        color: o.tag === 'Risky' ? LV.danger : LV.success,
        align: 'r',
      })
    if (!done)
      hit(x0 + 18, ry, w - 36, rowH, id, () => {
        if (b.multi) st.bs[selK] = on ? sel.filter((q) => q !== o.v) : sel.concat([o.v])
        else st.bs[selK] = o.v
        V.persist()
        dirty()
      })
  })
  const by = oy + n * rowH + 10,
    has = b.multi ? sel.length > 0 : sel != null
  if (!done)
    actBtn(x0 + 18, by, b.submit || 'Continue', 'primary', `${b.id}go`, () => bsSet(b.id, b.multi ? 'done' : sel), !has)
  else {
    icon('checkc', x0 + 28, by + 16, 16, LV.success, 1.6)
    const chosen = (b.multi ? sel : [sel])
      .map((v) => b.options.find((o) => o.v === v)?.label)
      .filter(Boolean)
      .join(', ')
    let t = chosen
    while (mw(t, 13, 500) > w - 150 && t.length > 6) t = t.slice(0, -2)
    text(t, x0 + 46, by + 16, { size: 13, weight: 500, color: LV.success })
    const rw = mw('Change', 12.5) + 20
    text('Change', x0 + w - 18, by + 16, { size: 12.5, color: H_(`${b.id}rs`) ? '#ffffff' : CORP.mute, align: 'r' })
    hit(x0 + w - 18 - rw, by + 4, rw, 24, `${b.id}rs`, () => {
      delete st.bs[b.id]
      V.persist()
      dirty()
    })
  }
  return { bottom: top + h, c: top + h + 22 }
}

BLK.form = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    done = st.bs[b.id] != null,
    tk = `${b.id}:text`,
    val = String(st.bs[tk] || ''),
    ql = G.wrap(b.q, w - 40, 14.5)
  const iy = top + 46 + ql.length * 21 + 8,
    h = iy - top + 38 + 14 + 32 + 16,
    foc = st.kb === 'field' && st.field && st.field.obj === st.bs && st.field.key === tk
  boxF(x0, top, w, h)
  headline(x0, top, w, done ? 'Answered' : 'Input required', done ? LV.success : '#4f86e8', 'Text')
  ql.forEach((l, i) => {
    text(l, x0 + 20, top + 46 + i * 21, { size: 14.5, weight: 600, color: CORP.text })
  })
  rect(x0 + 18, iy, w - 36, 38, '#141413', foc ? { r: 6, stroke: '#e8e6e1' } : { r: 6 })
  if (val) {
    editText(val, x0 + 30, iy + 19, {
      size: 13.5,
      color: done ? '#a3a19b' : '#efede7',
      active: foc && !done,
      maxW: w - 76,
    })
  } else {
    text(b.ph || '', x0 + 30 + caretSlot(foc && !done), iy + 19, { size: 13.5, color: '#6f6d68' })
    if (foc && !done) shapeshifter(x0 + 30, iy + 19, 18, '', 13.5)
  }
  if (!done)
    hit(
      x0 + 18,
      iy,
      w - 36,
      38,
      `${b.id}in`,
      () => {
        st.field = { obj: st.bs, key: tk }
      },
      { kb: 'field', cur: 'text' },
    )
  const by = iy + 38 + 14
  if (!done) actBtn(x0 + 18, by, 'Submit', 'primary', `${b.id}go`, () => bsSet(b.id, 'done'), !val.trim())
  else {
    icon('checkc', x0 + 28, by + 16, 16, LV.success, 1.6)
    text('Submitted', x0 + 46, by + 16, { size: 13, weight: 500, color: LV.success })
  }
  return { bottom: top + h, c: top + h + 22 }
}

BLK.plan = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    n = b.steps.length,
    done = b.steps.filter((s) => s.s === 'done').length,
    h = 58 + n * 30 + 12
  boxF(x0, top, w, h)
  headline(x0, top, w, 'Plan', '#4f86e8', `${done} of ${n} complete`)
  text(b.title, x0 + 20, top + 46, { size: 14.5, weight: 600, color: CORP.text })
  b.steps.forEach((s, i) => {
    const y = top + 76 + i * 30
    if (s.s === 'done') icon('checkc', x0 + 28, y, 15, LV.success, 1.6)
    else if (s.s === 'run') icon('retry', x0 + 28, y, 15, '#4f86e8', 1.7)
    else {
      disc(x0 + 28, y, 5.4, '#5a5a57')
      disc(x0 + 28, y, 4.2, CORP.surf)
    }
    text(s.t, x0 + 48, y, { size: 13, color: s.s === 'todo' ? '#7d7b75' : CORP.text })
    text(s.s === 'done' ? 'Done' : s.s === 'run' ? 'In progress' : 'Pending', x0 + w - 20, y, {
      size: 12,
      color: s.s === 'run' ? '#4f86e8' : CORP.dim,
      align: 'r',
    })
  })
  return { bottom: top + h, c: top + h + 22 }
}

const termHead = (x0, top, w, left, right, rcol) => {
  text(left, x0 + 18, top + 18, { size: 12, fam: MONO, color: '#c9c7c1' })
  text(right, x0 + w - 18, top + 18, { size: 11.5, color: rcol, align: 'r' })
}

BLK.output = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    lines = b.lines,
    maxCh = Math.floor((w - 40) / mw('M', 12.5, 400, MONO)),
    h = 36 + lines.length * 18 + 22
  rect(x0, top, w, h, '#141413', { r: 10, opacity: 0.78 })
  let cmd = `$ ${b.cmd}`
  while (mw(cmd, 12, 400, MONO) > w - 120 && cmd.length > 6) cmd = cmd.slice(0, -2)
  const ok = (b.exit || 0) === 0
  termHead(x0, top, w, cmd, ok ? 'exit 0' : `exit ${b.exit}`, ok ? LV.success : LV.danger)
  lines.forEach((l, i) => {
    const col = /^(error|✖|ERR)/i.test(l)
      ? '#e5534b'
      : /^(warn|!)/i.test(l)
        ? '#d99a1f'
        : /^(✔|ok|done)/i.test(l)
          ? '#4ec27a'
          : '#b9b7b1'
    text(l.slice(0, maxCh), x0 + 18, top + 54 + i * 18, { size: 12.5, fam: MONO, color: col })
  })
  return { bottom: top + h, c: top + h + 22 }
}

BLK.diff = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    h = 36 + b.lines.length * 18 + 22,
    a_ = b.lines.filter((l) => l[0] === '+').length,
    d_ = b.lines.filter((l) => l[0] === '-').length
  rect(x0, top, w, h, '#141413', { r: 10, opacity: 0.78 })
  termHead(x0, top, w, b.file, '', CORP.mute)
  text(`+${a_}`, x0 + w - 56, top + 18, { size: 11.5, fam: MONO, color: '#4ec27a', align: 'r' })
  text(`−${d_}`, x0 + w - 18, top + 18, { size: 11.5, fam: MONO, color: '#e5534b', align: 'r' })
  b.lines.forEach((l, i) => {
    const col = l[0] === '+' ? '#4ec27a' : l[0] === '-' ? '#e5534b' : '#9a9892',
      y = top + 54 + i * 18
    if (l[0] !== ' ') rect(x0 + 1, y - 9, w - 2, 18, col, { opacity: 0.1 })
    text(l.slice(0, Math.floor((w - 40) / mw('M', 12.5, 400, MONO))), x0 + 18, y, { size: 12.5, fam: MONO, color: col })
  })
  return { bottom: top + h, c: top + h + 22 }
}

BLK.progress = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    h = 98,
    done = b.pct >= 1
  boxF(x0, top, w, h)
  headline(x0, top, w, done ? 'Completed' : 'In progress', done ? LV.success : '#4f86e8', `${Math.round(b.pct * 100)}%`)
  text(b.label, x0 + 20, top + 46, { size: 14.5, weight: 600, color: CORP.text })
  rect(x0 + 20, top + 62, w - 40, 4, '#33332f', { r: 2 })
  rect(x0 + 20, top + 62, Math.max(4, (w - 40) * b.pct), 4, done ? LV.success : '#e8e6e1', { r: 2 })
  text(b.sub || '', x0 + 20, top + 82, { size: 12, color: CORP.mute })
  return { bottom: top + h, c: top + h + 22 }
}

BLK.sources = (b, X, c) => {
  let x = X,
    y = c
  text('Sources', X, y - 12, { size: 11.5, weight: 500, color: '#8c8a84' })
  y += 8
  b.items.forEach((s, i) => {
    const w = mw(s, 12.5) + 36,
      id = `src${Math.round(c)}${i}`
    if (x + w > X + V.TW && x > X) {
      x = X
      y += 32
    }
    rect(x, y - 13, w, 26, H_(id) ? '#2d2d2b' : '#1b1b1a', { r: 13, opacity: 0.7 })
    icon('globe', x + 15, y, 12, '#a3a19b', 1.3)
    text(s, x + 27, y, { size: 12.5, color: '#d3d1cb' })
    hit(x, y - 13, w, 26, id, () => toast(`Would open ${s}`))
    x += w + 8
  })
  return { bottom: y + 13, c: y + 13 + 22 }
}

export const AGENT_T = [
  'assistant',
  'muted',
  'tool',
  'p',
  'bullets',
  'card',
  'alert',
  'approval',
  'choice',
  'form',
  'plan',
  'output',
  'diff',
  'progress',
  'sources',
]

BLK.toolcall = (b, X, c) => {
  const x0 = X - 10,
    w = V.TW + 20,
    top = c - 8,
    openK = `${b.id}:open`,
    open = !!st.bs[openK],
    res = b.result || [],
    id = `${b.id}tc`
  const col = b.status === 'err' ? LV.danger : b.status === 'run' ? '#4f86e8' : LV.success,
    h = 36 + (open ? res.length * 18 + 16 : 0)
  if (H_(id) || open) rect(x0, top, w, h, '#1b1b1a', { r: 10, opacity: 0.45 })
  disc(x0 + 18, top + 18, 3, col)
  const nw = text(b.name, x0 + 32, top + 18, { size: 13, weight: 500, color: CORP.text })
  let arg = b.arg || ''
  const maxA = w - 32 - nw - 170
  while (mw(arg, 12, 400, MONO) > maxA && arg.length > 6) arg = arg.slice(0, -2)
  text(arg + (arg !== (b.arg || '') ? '…' : ''), x0 + 32 + nw + 10, top + 18, { size: 12, fam: MONO, color: CORP.dim })
  text(b.status === 'err' ? 'Failed' : b.status === 'run' ? 'Running' : `${b.ms} ms`, x0 + w - 38, top + 18, {
    size: 12,
    color: b.status === 'ok' ? CORP.dim : col,
    align: 'r',
  })
  icon(open ? 'chevU' : 'chevD', x0 + w - 20, top + 18, 12, CORP.mute, 1.6)
  hit(x0, top, w, 36, id, () => {
    st.bs[openK] = !open
    V.persist()
    dirty()
  })
  if (open) {
    res.forEach((l, i) => {
      text(l, x0 + 18, top + 54 + i * 18, {
        size: 12,
        fam: MONO,
        color: l[0] === '+' ? '#4ec27a' : l[0] === '-' ? '#e5534b' : /^(error|ERR)/i.test(l) ? '#e5534b' : '#b9b7b1',
      })
    })
  }
  return { bottom: top + h, c: top + h + 16 }
}

AGENT_T.push('toolcall')
