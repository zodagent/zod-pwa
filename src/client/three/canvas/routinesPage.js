import { actBtn } from './agentBlocks.js'
import { hashCol, MODALS } from './appCatalog.js'
import { conv, dirty, H_, select, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { LIVE, liveRoutines, liveRt, setRight, toast } from './chatActions.js'
import { relaysOn } from './daemonNeeded.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { badge, cnAll, cnInstall, cnTools, goPage, POL, segCtl, tile } from './pageWidgets.js'
import { DS, MONO } from './renderCore.js'
import './shortcuts.js'
import { G, V } from './shared.js'

/** One list panel for connectors (hairlines between rows, no cards): name + one quiet line, and whatever controls the row wants on its right. */
function _cnRows(x, y, w, rows) {
  const RH = 50
  rect(x, y, w, rows.length * RH, '#1d1c1b', { r: 12, stroke: '#2c2c2a' })
  rows.forEach((r, i) => {
    const ry = y + i * RH,
      cy = ry + RH / 2,
      hv = H_(r.id)
    if (i) rect(x + 14, ry, w - 28, 1, '#2a2a28')
    if (hv) rect(x + 4, ry + 3, w - 8, RH - 6, '#232322', { r: 9 })
    tile(x + 14, cy - 15, 30, r.name, hashCol(r.name), r.ic, r.logo)
    hit(x, ry, w, RH, r.id, r.fn)
    const rw = r.right ? r.right(x + w - 14, cy) : 0,
      room = w - 62 - rw - 18
    let t = r.name
    while (t.length > 3 && mw(t, 14, 500) > room) t = t.slice(0, -2)
    text(t === r.name ? t : `${t}…`, x + 58, cy - 8, { size: 14, weight: 500, color: '#f1efe9' })
    let sub = r.sub || ''
    while (sub.length > 3 && mw(sub, 12) > room) sub = sub.slice(0, -2)
    if (sub) text(sub === r.sub ? sub : `${sub}…`, x + 58, cy + 10, { size: 12, color: '#8c8a84' })
  })
  return rows.length * RH
}

const _CN_KINDS = [
  ['github', 'GitHub link'],
  ['addr', 'Address'],
  ['cmd', 'Command'],
]

const _CN_FORM = {
  github: [
    'link',
    'github.com/you/your-app',
    'Zod runs it from the repository with bunx (a private repository takes a token).',
  ],
  addr: ['addr', 'https://your-domain/mcp', 'An MCP server running over HTTP, plus a token if it wants one.'],
  cmd: ['cmd', 'npx -y @modelcontextprotocol/server-everything', 'Any program that speaks MCP over stdio.'],
}

function searchFieldX(x, y, w, key, ph) {
  const foc = st.kb === 'field' && st.field && st.field.obj === st && st.field.key === key
  rect(x, y, w, 40, '#1b1b1a', { r: DS.rIn, stroke: foc ? DS.accent : DS.line })
  icon('search', x + 22, y + 20, 15, foc ? DS.accent : '#a3a19b', 1.4)
  const v = st[key]
  if (v) {
    editText(v, x + 42, y + 20, { size: 14, color: '#efede7', active: foc, maxW: w - 70 })
  } else {
    text(ph, x + 42 + caretSlot(foc), y + 20, { size: 14, color: '#6f6d68' })
    if (foc) shapeshifter(x + 42, y + 20, 18, '', 14)
  }
  hit(
    x,
    y,
    w,
    40,
    `sfx${key}`,
    () => {
      st.field = { obj: st, key }
    },
    { kb: 'field', cur: 'text' },
  )
}

MODALS.models = (_m) => {
  const q = (st.mq || '').toLowerCase(),
    list = DATA.models.filter((n) => n.toLowerCase().includes(q)),
    w = Math.min(440, V.W - 32),
    h = 130 + Math.max(1, list.length) * 46 + 16,
    y = G.modalY(h, Math.max(16, (V.H - h) / 2 - 20)),
    x = G.modalBox(w, h, y)
  text('Choose the model', x + 24, y + 32, { size: 17, weight: 600, color: '#f1efe9' })
  icon('x', x + w - 28, y + 32, 16, H_('mx') ? '#f1efe9' : '#a3a19b', 1.5)
  hit(x + w - 42, y + 18, 28, 28, 'mx', G.closeModal)
  searchFieldX(x + 18, y + 54, w - 36, 'mq', 'Search models')
  list.forEach((n, i) => {
    const ry = y + 112 + i * 46,
      on = st.model === n,
      id = `mo${i}`
    rect(x + 14, ry, w - 28, 40, on ? '#2f2e2b' : H_(id) ? '#2a2927' : '#262625', { r: 10 })
    disc(x + 34, ry + 20, 4, '#4ec27a')
    text(n, x + 50, ry + 20, { size: 14, color: '#e3e1db' })
    if (on) icon('check', x + w - 38, ry + 20, 15, '#4ec27a', 1.8)
    hit(x + 14, ry, w - 28, 40, id, () => {
      st.model = n
      G.closeModal()
      toast(`Model: ${n}`)
    })
  })
  if (!list.length) text(`No model matches “${st.mq}”`, x + 24, y + 134, { size: 13, color: '#8c8a84' })
}

MODALS.connector = (m) => {
  const c = cnAll().find((z) => z.id === m.id)
  if (!c) return
  const w = Math.min(600, V.W - 32),
    tools = cnTools(c),
    on = !!st.inst[c.id],
    dl = G.wrap(c.desc || '', w - 56, 13.5),
    h = 190 + dl.length * 19 + tools.length * 44 + (c.perm?.length ? 40 : 0) + 62,
    y = G.modalY(h, Math.max(12, (V.H - h) / 2)),
    x = G.modalBox(w, h, y)
  tile(x + 24, y + 24, 46, c.name, hashCol(c.name), '', c.id)
  text(c.name, x + 84, y + 40, { size: 19, weight: 600, color: '#f1efe9' })
  text(`${c.cat || 'Custom'}  ·  ${c.by || ''}${c.lic ? `  ·  ${c.lic}` : ''}`, x + 84, y + 62, {
    size: 12.5,
    color: '#8c8a84',
  })
  icon('x', x + w - 28, y + 32, 16, H_('mx') ? '#f1efe9' : '#a3a19b', 1.5)
  hit(x + w - 42, y + 18, 28, 28, 'mx', G.closeModal)
  dl.forEach((l, i) => {
    text(l, x + 28, y + 100 + i * 19, { size: 13.5, color: '#c9c7c1' })
  })
  let yy = y + 100 + dl.length * 19 + 8
  text((c.transport || 'stdio') + (c.command ? `  ·  ${c.command} ${c.args || ''}` : ''), x + 28, yy + 10, {
    size: 12,
    fam: MONO,
    color: '#8c8a84',
  })
  yy += 30
  if (c.perm?.length) {
    let px = x + 28
    c.perm.forEach((p) => {
      px += badge(px, yy + 6, p.toUpperCase(), '#a3a19b') + 6
    })
    yy += 32
  }
  text('TOOLS', x + 28, yy + 8, { size: 10.5, weight: 700, color: '#8c8a84' })
  yy += 22
  tools.forEach((t, i) => {
    const pol = st.pol[t] || (/delete|write/.test(t) ? 'ask' : 'allow')
    text(t, x + 28, yy + 22 + i * 44, { size: 13, fam: MONO, color: '#e3e1db' })
    segCtl(x + w - 28, yy + 22 + i * 44, POL, pol, `tp${t}`, (v) => {
      st.pol[t] = v
      V.persist()
      dirty()
    })
  })
  yy += tools.length * 44 + 16
  if (on) {
    actBtn(x + 28, yy, 'Remove', 'ghost', 'cdel', () => {
      delete st.inst[c.id]
      if (c.custom) st.custom = st.custom.filter((z) => z.id !== c.id)
      V.persist()
      G.closeModal()
    })
    text('Policy', x + w - 28 - 200, yy + 16, { size: 12.5, color: '#8c8a84' })
    segCtl(x + w - 28, yy + 16, POL, st.cnPol[c.id] || 'ask', 'cmp', (v) => {
      st.cnPol[c.id] = v
      V.persist()
      dirty()
    })
  } else
    actBtn(x + 28, yy, 'Add', 'primary', 'cadd', () => {
      cnInstall(c)
    })
}

/* ---------- Routines ---------- */
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const whenText = (r) =>
  r.mode === 'manual'
    ? 'By hand'
    : r.mode === 'once'
      ? `Once, ${r.time || '09:00'}`
      : r.mode === 'interval'
        ? `Every ${r.every || 60} min`
        : r.mode === 'daily'
          ? `Every day at ${r.time || '09:00'}`
          : r.mode === 'weekdays'
            ? `Weekdays at ${r.time || '09:00'}`
            : r.mode === 'weekly'
              ? `Every ${WD[r.weekday == null ? 1 : r.weekday]} at ${r.time || '09:00'}`
              : 'When something happens'

const RESULTS = {
  'builtin-briefing': 'Nothing needs you this morning.',
  'builtin-health': 'Zod is healthy.',
  'builtin-connectors': 'Every connector is connected.',
  'builtin-routine-doctor': 'Every routine is running well.',
  'builtin-weekly-review': '41 chats, 6 routines (5 run with no model).',
}

/* a notification's Open: the chat it came from, the Routines page for a routine's, or just the list */
export function noteOpen(n) {
  if (n.session && conv(n.session)) {
    setRight(false)
    select(n.session)
    return
  }
  if (n.link === 'schedule' || String(n.link).startsWith('routine:')) {
    st.rtSel = String(n.link).startsWith('routine:') ? n.link.slice(8) : null
    goPage('Routines')
    if (st.rtSel && relaysOn()) G.openRelay(st.rtSel)
    return
  }
  toast('Nothing more to open for this one')
}

function addNote(title, sub, level) {
  st.notes = st.notes || []
  st.notes.unshift({ id: `n${Date.now()}`, title, sub, level: level || 'info', t: Date.now(), unread: true })
  V.persist()
}

export function runRoutine(r) {
  if (LIVE) {
    toast(`Running “${r.title}”`)
    liveRt('run', r)
    setTimeout(liveRoutines, 2500)
    return
  }
  const run = {
    id: `run${Date.now()}`,
    rid: r.id,
    title: r.title,
    t: Date.now(),
    status: 'running',
    ms: 0,
    result: '',
    calls: [],
  }
  st.runs.unshift(run)
  st.bgRuns++
  toast(`Running “${r.title}”`)
  dirty()
  setTimeout(() => {
    run.status = 'ok'
    run.ms = 900 + Math.round(Math.random() * 1500)
    run.result = RESULTS[r.id] || `Done: ${r.goal.slice(0, 60)}`
    run.calls = ['records_find', 'routine_list'].slice(0, 1 + (run.ms % 2))
    r.last = run.t
    st.bgRuns = Math.max(0, st.bgRuns - 1)
    addNote(`${r.title} finished`, run.result, 'ok')
    V.persist()
    dirty()
  }, 1500)
}

export const stCol = (s) => (s === 'ok' ? '#4ec27a' : s === 'failed' ? '#e5534b' : '#4f86e8')

export const stIc = (s) => (s === 'ok' ? 'checkc' : s === 'failed' ? 'xcirc' : 'retry')

Object.assign(G, { addNote })
