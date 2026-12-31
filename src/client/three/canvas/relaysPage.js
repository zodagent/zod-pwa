// The Relays page, as an answer in the chat: "My relays" (a row for each: its apps, what it does, when it runs, how it last went, a switch), one relay opened (its
// steps, its runs, Run now), and "Connected apps". Shown when the daemon has relays (relayWords.js RELAYS_API); an older daemon keeps Routines and Connectors.
import { hashCol } from './appCatalog.js'
import { dirty, H_, st } from './appState.js'
import { copyText } from './chatActions.js'
import { plain } from './chatAsk.js'
import { hintLine, listLines } from './chatMin.js'
import { clip, start } from './chatSay.js'
import { extensionHint, installHint } from './daemonNeeded.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { logoOf } from './logos.js'
import { pTabs, srcBox } from './pageWidgets.js'
import { appOp, openRelay, RL, removeRelay, runRelay, setRelay } from './relays.js'
import { appStatus, fromNow, lastLine, plainResult, relayColour, stepsOf, whenLine } from './relayWords.js'
import { confirmAct } from './settingsNetwork.js'
import { G, V } from './shared.js'

const PER = 10
const TABS = { 'My relays': 'relays', 'Connected apps': 'apps' }

/** A line that ends in "…" when it is wider than `w`. */
function line(t, x, y, w, o) {
  let s = String(t || '')
  while (s.length > 3 && mw(s, o.size, o.weight) > (s === String(t || '') ? w : w - 10)) s = s.slice(0, -2)
  text(s === String(t || '') ? s : `${s.trimEnd()}…`, x, y, { nb: 1, ...o })
}

/** A destructive word that is pressed twice. */
const twice = (key, label, fn) => {
  const sure = st.confirm?.key === key && performance.now() - st.confirm.t < 4000
  return {
    label: sure ? 'Click to confirm' : label,
    color: sure ? '#e5534b' : '#c0605a',
    fn: () => confirmAct(key, fn),
  }
}

/** An app's own logo, plain on the page; one without a logo is its first letter in its colour. */
function mark(a, x, y, s) {
  const lg = logoOf(a.id)
  if (lg?.state === 'ok') G.imgPlane(lg, x, y, s, s, 0)
  else
    text(String(a.name || '?')[0].toUpperCase(), x + s / 2, y + s / 2, {
      size: Math.round(s * 0.8),
      weight: 700,
      color: hashCol(a.name),
      align: 'c',
    })
}

/** The apps a relay uses, in order, as names with an arrow between them. An app that is not connected is amber. Returns the width. */
function flow(x, y, w, apps) {
  let cx = x
  for (const [i, a] of apps.entries()) {
    const nw = mw(a.name, 12.5, 500)
    if (cx + nw + 41 > x + w && i) {
      text(`+${apps.length - i}`, cx + 4, y, { size: 12, color: '#8c8a84', nb: 1 })
      return
    }
    if (i) {
      icon('arrow', cx + 6, y, 11, '#6f6d68', 1.5)
      cx += 20
    }
    mark(a, cx, y - 8, 16)
    const off = a.kind !== 'builtin' && a.status !== 'connected' && a.status !== 'connecting'
    text(a.name, cx + 21, y, { size: 12.5, weight: 500, color: off ? '#d99a1f' : '#bdbbb5', nb: 1 })
    cx += nw + 29
  }
}

/** The thin line between two rows. */
const between = (x, y, w, i) => i && rect(x, y - 5, w, 1, '#33332f')

/** One relay as a row. Returns its height. */
function relayRow(r, x, y, w, i) {
  const id = `rly:${r.id}`,
    apps = r.apps || [],
    busy = RL.busy.has(r.id),
    h = apps.length ? 108 : 86,
    iw = w
  between(x, y, w, i)
  hit(x, y, w, h, id, () => openRelay(r.id))
  rect(x, y + 18, 7, 7, relayColour(r), { r: 3.5 })
  line(r.title, x + 16, y + 21, iw - 70, {
    size: 14,
    weight: 600,
    color: H_(id) ? '#ffffff' : r.on ? '#f1efe9' : '#a3a19b',
  })
  G.toggle(x + w - 32, y + 22, !!r.on, `rlt:${r.id}`, () => setRelay(r, !r.on))
  let ly = y + 43
  line(r.what, x, ly, iw, { size: 13, color: '#a9a7a1' })
  if (apps.length) {
    ly += 22
    flow(x, ly, iw, apps)
  }
  ly += 23
  // when it runs on the left, how it stands on the right: the problem when there is one, else the last run
  const when = whenLine(r)
  line(when, x, ly, iw * 0.5, { size: 12, color: '#7d7b75' })
  const left = Math.min(mw(when, 12), iw * 0.5) + 20,
    say = busy ? 'Running…' : r.problem || lastLine(r)
  let s = say
  while (s.length > 3 && mw(s, 12) > iw - left) s = s.slice(0, -2)
  text(s === say ? s : `${s.trimEnd()}…`, x + w, ly, {
    size: 12,
    color: !busy && r.problem ? relayColour({ ...r, on: true }) : '#8c8a84',
    align: 'r',
    nb: 1,
  })
  return h
}

const RUNTIME = 'zod-daemon runtime install'

/** What stops every relay, said above the list: the daemon is not answering, or its runtime is not installed. */
function trouble(x, y, w, L) {
  let h = 0
  if (RL.error) h += hintLine(x, y, w, [{ label: RL.error, color: '#e5534b' }], 'rle')
  if (L?.runtime?.installed === false)
    h += hintLine(
      x,
      y + h,
      w,
      [
        { label: `Relays can't run yet. In a terminal, run: ${RUNTIME}`, color: '#d99a1f' },
        { label: 'Copy the command', on: true, fn: () => copyText(RUNTIME) },
      ],
      'rlr',
    )
  return h
}

const newRelay = () =>
  start(
    'Make a relay that ',
    'Finish the sentence in the message box and send it: I will make the relay and say when it is ready.',
  )

function mine(x, y, w, L) {
  const list = L?.relays || [],
    shown = list.slice(0, PER * (st.relayPages || 1)),
    c = L?.counts || {}
  let yy =
    y +
    hintLine(
      x,
      y,
      w,
      [
        {
          label: list.length
            ? `${c.on || 0} of ${list.length} on${c.attention ? `, ${c.attention} need${c.attention === 1 ? 's' : ''} a look` : ''}`
            : L
              ? 'No relays yet. A relay is something I do on my own: on a timetable, or when you ask.'
              : 'Reading your relays…',
          dim: true,
        },
        ...extensionHint('A relay that uses your browser'),
        { label: 'New relay', on: true, fn: newRelay },
      ],
      'rln',
    )
  yy += 4
  for (const [i, r] of shown.entries()) yy += relayRow(r, x, yy, w, i) + 8
  if (list.length > shown.length)
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label: `Show ${Math.min(PER, list.length - shown.length)} more`,
          on: true,
          fn: () => {
            st.relayPages = (st.relayPages || 1) + 1
            dirty()
          },
        },
      ],
      'rlm',
    )
  return yy - y
}

function runRows(runs) {
  return runs.slice(0, 30).map((z) => {
    const ok = z.status === 'ok',
      ms = Date.parse(z.finishedAt) - Date.parse(z.startedAt)
    return {
      mark: '●',
      markColor: ok ? '#3fb97a' : '#e5534b',
      text: plainResult(z.result) || (ok ? 'Finished, with nothing to say' : 'Failed'),
      sub: `${fromNow(z.startedAt)}${ms >= 0 ? ` · ${ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`}` : ''}`,
    }
  })
}

/** Lines of plain text that wrap. Returns the height. */
function para(t, x, y, w, color) {
  const ls = G.wrap(String(t), w, 13)
  ls.forEach((l, i) => {
    text(l, x, y + 9 + i * 19, { size: 13, color, nb: 1 })
  })
  return ls.length * 19 + 8
}

/** One relay, opened. */
function detail(x, y, w, r) {
  const one = RL.one?.id === r.id ? RL.one : null,
    busy = RL.busy.has(r.id),
    apps = r.apps || [],
    broken = apps.filter((a) => a.kind !== 'builtin' && ['failed', 'disconnected', 'missing'].includes(a.status))
  let yy = y + hintLine(x, y, w, [{ label: '‹ My relays', fn: () => openRelay(null) }], 'rlb') + 6
  line(r.title, x, yy + 10, w - 60, { size: 19, weight: 600, color: '#f1efe9' })
  G.toggle(x + w - 34, yy + 11, !!r.on, `rlt:${r.id}`, () => setRelay(r, !r.on))
  yy += 32
  if (r.what) yy += para(r.what, x, yy, w, '#bdbbb5')
  if (apps.length) {
    flow(x, yy + 10, w, apps)
    yy += 30
  }
  yy += para(whenLine(r), x, yy, w, '#8c8a84')
  if (r.problem) yy += para(r.problem, x, yy, w, relayColour({ ...r, on: true }))
  yy += hintLine(
    x,
    yy + 2,
    w,
    [
      { label: busy ? 'Running…' : 'Run now', on: true, fn: busy ? undefined : () => runRelay(r) },
      ...broken.map((a) => ({
        label: RL.busy.has(`app:${a.id}`) ? `Connecting ${a.name}…` : `Reconnect ${a.name}`,
        on: true,
        fn: () => appOp(a, 'connect'),
      })),
      {
        label: 'Change it',
        fn: () =>
          start(
            `Change the relay “${r.title}”: `,
            'Say what should be different and send it: I will change the relay.',
          ),
      },
      twice(`rlx:${r.id}`, 'Delete', () => removeRelay(r)),
    ],
    'rla',
  )
  yy += 14
  if (!one) return yy + hintLine(x, yy, w, [{ label: 'Reading its steps and runs…', dim: true }], 'rlw') - y
  if (one.error) return yy + hintLine(x, yy, w, [{ label: one.error, color: '#e5534b' }], 'rlw') - y
  const steps = stepsOf(one.source, apps)
  yy += listLines(
    x,
    yy,
    w,
    'STEPS',
    steps.length
      ? steps.slice(0, 20).map((s, i) => ({ mark: String(i + 1), text: s.app ? `${s.app}: ${s.does}` : s.does }))
      : [{ text: 'Its script calls no tool I can name. Open the script to see what it does.', dim: true }],
    'rls',
  )
  yy += hintLine(
    x,
    yy + 4,
    w,
    [
      {
        label: st.relayCode ? 'Hide the script' : 'Show the script',
        fn: () => {
          st.relayCode = !st.relayCode
          dirty()
        },
      },
    ],
    'rlc',
  )
  if (st.relayCode && one.source) yy += srcBox(x, yy + 6, w, one.source) + 10
  yy += 14
  yy += listLines(x, yy, w, 'RUNS', one.runs.length ? runRows(one.runs) : [{ text: 'No runs yet.', dim: true }], 'rlh')
  return yy - y
}

/** One connected app as a row: its logo, its status and tools, and what can be done with it. */
function appRow(a, x, y, w, i) {
  const id = `rlapp:${a.id}`,
    busy = RL.busy.has(`app:${a.id}`),
    [words, colour] = appStatus(a),
    up = a.status === 'connected',
    n = (a.tools || []).length,
    small = w < 520, // a phone: what can be done with it goes under it
    base = a.error ? 74 : 54,
    h = base + (small ? 26 : 0)
  between(x, y, w, i)
  mark(a, x, y + 16, 22)
  const acts = [
    up
      ? {
          label: 'What can it do?',
          fn: () => start(`What can the ${a.name} app do? `, 'Send it and I will look into it.'),
        }
      : {
          label: busy || a.status === 'connecting' ? 'Connecting…' : 'Reconnect',
          on: true,
          fn: () => appOp(a, 'connect'),
        },
    ...(up ? [{ label: 'Disconnect', fn: () => appOp(a, 'disconnect') }] : []),
    twice(`rlax:${a.id}`, 'Remove', () => appOp(a, 'remove')),
  ]
  const aw = acts.reduce((s, it) => s + mw(it.label, 12.5, it.on ? 600 : 500) + 20, 0),
    room = w - 38 - (small ? 0 : aw)
  line(a.name, x + 36, y + 19, room, { size: 14, weight: 600, color: '#f1efe9' })
  rect(x + 36, y + 33, 6, 6, colour, { r: 3 })
  line(up ? `${words} · ${n} tool${n === 1 ? '' : 's'}` : words, x + 47, y + 36, room - 11, {
    size: 12,
    color: '#8c8a84',
  })
  if (a.error) line(a.error, x + 36, y + 57, w - 36, { size: 12, color: '#e5534b' })
  if (small) hintLine(x + 36, y + base - 2, w - 36, acts, id)
  else hintLine(x + w - aw, y + 19, aw, acts, id, true)
  return h
}

const addApp = () =>
  start(
    'Connect the app ',
    'Say which app, in the message box, and send it: I will connect it and tell you what it can do.',
  )

function apps(x, y, w, L) {
  const list = L?.apps || []
  let yy =
    y +
    hintLine(
      x,
      y,
      w,
      [
        {
          label: list.length
            ? 'Relays use these, and so can any chat, without a relay.'
            : L
              ? 'No apps connected yet. Once one is, any chat or relay can use it.'
              : 'Reading your apps…',
          dim: true,
        },
        { label: 'Add an app', on: true, fn: addApp },
      ],
      'rlp',
    )
  yy += 4
  for (const [i, a] of list.entries()) yy += appRow(a, x, yy, w, i) + 8
  return yy - y
}

function relays(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const L = RL.list,
      tab = st.relayTab || 'relays',
      was = V.PTW,
      open = tab === 'relays' && st.relaySel ? L?.relays?.find((r) => r.id === st.relaySel) : null
    V.PTW = w - 24
    icon('relay', x + 9, y + 16, 18, '#e8b84a', 1.5)
    let yy =
      pTabs(
        x + 22,
        y + 16,
        Object.keys(TABS),
        Object.keys(TABS).find((k) => TABS[k] === tab),
        'rlt',
        (t) => {
          st.relayTab = TABS[t]
          st.relaySel = null
          dirty()
        },
      ) - 4
    V.PTW = was
    yy += hintLine(x, yy, w, installHint('Relays'), 'rli') - (installHint('Relays').length ? 0 : 24)
    yy += trouble(x, yy, w, L)
    yy += open ? detail(x, yy, w, open) : tab === 'apps' ? apps(x, yy, w, L) : mine(x, yy, w, L)
    return yy - y
  })
}

Object.assign(G.viewBlocks, { 'zod-relays': relays })

/** What the page shows, in words, for the model (chatUiNotes.js). */
G.relaysSummary = () => {
  const L = RL.list
  if (!L) return ''
  const rs = L.relays
    .slice(0, 12)
    .map((r) => `${r.title} [${r.id}] (${r.on ? 'on' : 'off'}, ${clip(r.problem || lastLine(r), 60)})`)
  return `relays: ${rs.join('; ') || 'none'}. Connected apps: ${(L.apps || []).map((a) => `${a.name} (${a.status})`).join('; ') || 'none'}`
}
