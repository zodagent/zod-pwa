// Components Jev composes, drawn in the chat and fully usable there (shared/ui-spec.js is the catalog): a form whose fields take text, numbers, yes or no,
// one or several choices and a slider, and the answers go back as one message; and views of the person's own data (stats, bars, a table, a list).
// Text and numbers are typed in the message box as the answer to the field that asked (the same way a setting's new value is).

import { answersText, validateSpec } from '../../../shared/ui-spec.js'
import { dirty, H_, msgsOf, st } from './appState.js'
import { editText } from './caret.js'
import { plain } from './chatAsk.js'
import { headline, hintLine, lineSlider, listLines } from './chatMin.js'
import { fence } from './chatPanelTexts.js'
import { note } from './chatSay.js'
import { dashboardView, dataView } from './chatUiData.js'
import { calendar, timeGrid } from './chatUiPick.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { inlineField } from './inlineField.js'
import { MONO } from './renderCore.js'
import { send } from './sendAndReply.js'
import { G } from './shared.js'

const STATE = new Map() // block number -> { values, sent, open }

const json = (b) => {
  try {
    return JSON.parse(b.text)
  } catch {
    return null
  }
}

/** What the person typed, as the value the field takes: a number, a date as YYYY-MM-DD, a time as HH:MM. Returns an error in words, or '' when it is fine. */
function normalise(f, vals) {
  const raw = vals[f.id]
  if (raw === undefined || raw === '') return ''
  const t = String(raw).trim()
  if (f.type === 'number') {
    const num = Number(t.replace(',', '.'))
    if (!Number.isFinite(num)) return `“${t}” is not a number (${f.label}).`
    vals[f.id] = num
  } else if (f.type === 'date') {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00`) : new Date(t)
    if (Number.isNaN(+d)) return `“${t}” is not a date (${f.label}). Try 2027-03-14 or 14 March, or pick it.`
    vals[f.id] =
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  } else if (f.type === 'time') {
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(t)
    if (!m) return `“${t}” is not a time (${f.label}). Try 14:30 or 2 pm, or pick it.`
    let h = Number(m[1])
    if (m[3]?.toLowerCase() === 'pm' && h < 12) h += 12
    if (m[3]?.toLowerCase() === 'am' && h === 12) h = 0
    vals[f.id] = `${String(h).padStart(2, '0')}:${m[2] || '00'}`
  } else vals[f.id] = t
  return ''
}

const TYPED = ['text', 'longtext', 'number', 'date', 'time']
const HOLD = {
  text: 'Type your answer',
  longtext: 'Type here',
  number: '0',
  date: 'YYYY-MM-DD, or 14 March',
  time: '14:30, or 2 pm',
}

/** The words you press at the right of a field: a counter's − and +, a picker's Pick, or (for the choices) the choices themselves. null for a slider. */
function fieldItems(f, vals, live, S) {
  const v = vals[f.id]
  if (f.type === 'number') {
    const step = f.step || 1,
      min = f.min ?? 0,
      max = f.max ?? 1e9,
      bump = (d) => () => {
        vals[f.id] = Math.max(min, Math.min(max, Math.round(((Number(v) || 0) + d) * 1e6) / 1e6))
      }
    return live
      ? [
          { label: '−', fn: bump(-step) },
          { label: '+', fn: bump(step) },
        ]
      : []
  }
  if (f.type === 'date' || f.type === 'time') {
    const open = S.open === f.id
    return live
      ? [
          {
            label: open ? 'Close' : f.type === 'date' ? 'Pick a date' : 'Pick a time',
            on: !open,
            fn: () => (S.open = open ? null : f.id),
          },
        ]
      : []
  }
  if (f.type === 'text' || f.type === 'longtext') return []
  if (f.type === 'rating')
    return [1, 2, 3, 4, 5].map((n) => ({
      label: '★',
      on: (v || 0) >= n,
      fn: live ? () => (vals[f.id] = v === n ? undefined : n) : undefined,
    }))
  if (f.type === 'yesno')
    return [true, false].map((b) => ({
      label: b ? 'Yes' : 'No',
      on: v === b,
      fn: live ? () => (vals[f.id] = b) : undefined,
    }))
  if (f.type === 'choice')
    return f.options.map((o) => ({ label: o, on: v === o, fn: live ? () => (vals[f.id] = o) : undefined }))
  if (f.type === 'multi')
    return f.options.map((o) => {
      const on = (v || []).includes(o)
      return {
        label: on ? `✓ ${o}` : o,
        on,
        fn: live ? () => (vals[f.id] = on ? v.filter((z) => z !== o) : [...(v || []), o]) : undefined,
      }
    })
  return null
}

function formView(x, y, w, spec, n) {
  let S = STATE.get(n)
  if (!S) {
    S = { values: {}, sent: false, open: null }
    // Enter on a field takes what was typed (a number, a date, a time) and leaves the line
    Object.defineProperty(S.values, 'onEnter', {
      value() {
        const f = spec.fields.find((q) => q.id === st.field?.key),
          bad = f ? normalise(f, S.values) : ''
        if (bad) note('danger', bad)
        st.kb = null
        dirty()
      },
      enumerable: false,
    })
    STATE.set(n, S)
  }
  const vals = S.values
  let yy = y + headline(x, y, w, S.sent ? `${spec.title} · sent` : spec.title, S.sent ? '#3fb97a' : '#e8b84a')
  spec.fields.forEach((f, i) => {
    const id = `ui${n}f${i}`,
      live = !S.sent,
      lw = mw(f.label, 13.5, 600),
      items = fieldItems(f, vals, live, S)
    if (f.section) {
      // a heading over the questions of one part of a long form
      text(f.section.toUpperCase(), x + 4, yy + 12, { size: 10.5, weight: 700, color: '#e8b84a', nb: 1 })
      rect(x, yy + 22, w, 1, '#33322f')
      yy += 34
    }
    text(f.label, x + 4, yy + 8, { size: 13.5, weight: 600, color: '#e3e1db', nb: 1 })
    if (TYPED.includes(f.type)) {
      // a line to type on, in the form: beside the label when there is room (the counter's or the picker's words at its right), under it otherwise
      const extra = items.reduce((a, it) => a + mw(it.label, 12.5, it.on ? 600 : 500) + 20, 0),
        same = f.type !== 'longtext' && w - lw - 24 - extra >= 140,
        fx = same ? x + lw + 24 : x,
        fw = same ? x + w - extra - fx : w
      if (live) inlineField(fx, same ? yy - 6 : yy + 20, fw, vals, f.id, id, { placeholder: HOLD[f.type] })
      else if (vals[f.id] !== undefined)
        text(String(vals[f.id]), fx + 2, same ? yy + 8 : yy + 30, { size: 13, color: '#bdbbb5', nb: 1 })
      if (items.length) hintLine(x, yy, w, items, `${id}x`, true)
      yy += same ? 28 : 52
      if (S.open === f.id && live)
        yy +=
          4 +
          (f.type === 'date'
            ? calendar(x, yy, w, vals[f.id], `${id}c`, (d) => {
                vals[f.id] = d
                S.open = null
              })
            : timeGrid(x, yy, w, vals[f.id], `${id}t`, (t) => {
                vals[f.id] = t
              }))
    } else if (items) {
      // the label on the left and its controls on the right of the same line (justify between), or under it when they do not fit together
      const need = items.reduce((a, it) => a + mw(it.label, 12.5, it.on ? 600 : 500) + 20, -20)
      if (lw + 40 + need <= w) yy += hintLine(x, yy, w, items, id, true)
      else {
        yy += 22
        yy += hintLine(x, yy, w, items, id)
      }
    } else if (f.type === 'slider') {
      // the label, the scale and its value on one line when there is room
      if (vals[f.id] === undefined) vals[f.id] = f.min
      const room = w - lw - 90,
        same = room >= 110,
        sx = same ? x + lw + 28 : x + 4,
        sy = same ? yy + 8 : yy + 32
      lineSlider(sx, sy, same ? room : Math.max(80, w - 90), vals[f.id], f.min, f.max, `${id}s`, f.id, vals, f.step)
      text(String(Math.round(vals[f.id] * 100) / 100), x + w - 4, sy, {
        size: 13,
        weight: 600,
        color: '#e8b84a',
        align: 'r',
        nb: 1,
      })
      yy += same ? 24 : 46
    }
    yy += 4
  })
  yy += hintLine(
    x,
    yy,
    w,
    S.sent
      ? [{ label: 'Your answers were sent.', dim: true }]
      : [
          {
            label: spec.submit,
            on: true,
            fn: () => {
              // what was typed is read as a number, a date or a time first; a line that does not read stops the send and says which
              const bad = spec.fields.map((f) => normalise(f, vals)).find(Boolean)
              if (bad) return note('danger', bad)
              S.sent = true
              dirty()
              send(answersText(spec, vals))
            },
          },
        ],
    `ui${n}s`,
  )
  return yy - y
}

/* ---------- the playground: say what to ask or show, Jev builds it under the line, and it works right there ---------- */
const TRY = [
  'applicant: full name, email, phone, birthday; the role: position, years of experience, skills: python, go or rust, earliest start date, expected salary; the fit: why you want this job, how motivated from 1 to 5, can you relocate yes or no',
  'wedding planner: the couple: names, wedding date, guest count, budget; the food: starter, main, vegetarian guests yes or no, allergies; the party: music genre rock, jazz or pop, ceremony time, playlist notes, how excited from 1 to 5',
  'clinical intake: patient: full name, birthday, phone, emergency contact; health: allergies, medications, smoker yes or no, pain level from 1 to 10, symptoms since when; visit: preferred day Monday, Tuesday or Friday, preferred time, anything else we should know',
  'conference registration: you: name, email, company, role; the days: which days: Monday, Tuesday or Wednesday, workshop: design, backend or security, dietary needs, arrival time; extras: t-shirt size small, medium or large, need a visa letter yes or no, how likely to recommend from 0 to 10',
  'bug triage: report: title, what happened, what you expected, steps to reproduce; impact: how bad from 1 to 5, users affected, platform: mac, windows or linux, first seen date; follow up: can you reproduce it yes or no, who owns it, deadline, notes',
  'product launch checklist: the product: name, launch date, target audience, price; the team: owner, designers needed, engineers needed, approvals needed yes or no; the channels: channels: email, social or press, launch time, budget, risks, success target from 1 to 10',
  'home renovation request: the home: address, size in square metres, year built; the work: rooms: kitchen, bathroom or living room, style modern, classic or rustic, start date, deadline; the money: budget, financing needed yes or no, permit needed yes or no, how flexible from 1 to 5, notes',
  'research study intake: participant: age, occupation, country; habits: hours of sleep, exercise days from 0 to 7, diet: vegan, vegetarian or omnivore, caffeine yes or no; availability: sessions: morning, afternoon or evening, first available date, preferred time, consent given yes or no, questions for us',
  'event venue booking: the event: event name, date, start time, end time, guest count; the space: room: ballroom, garden or rooftop, layout: theatre, banquet or cocktail, accessible seating needed yes or no; the services: catering: breakfast, lunch or dinner, av equipment, decorations, special requests',
  'performance review: the person: employee name, role, review date; the work: goals met from 1 to 5, communication from 1 to 5, quality from 1 to 5, strengths, areas to improve; the future: promotion ready yes or no, training wanted: leadership, technical or product, next review date, comments',
  'my activity: messages by weekday as bars, busiest hours of the day as columns, the last 30 days as a line, every day of the last half year as a heat map',
  'overview of my work: latest chats as a table, busiest chats as a ranking, routine status as numbers, each routine as a table, notifications by level as numbers',
  'my apps: tools per app as a ranking, each connected app as a table, notifications by level as numbers, routine status as bars',
  'weekly review: the last 30 days as a line, messages by weekday as columns, busiest chats as a ranking, latest chats as a list',
  'health of my setup: each routine as a table, routine status as numbers, each connected app as a list, notifications by level as bars',
  'when I work: busiest hours of the day as columns, messages by weekday as a ranking, the half year as a heat map',
  'my chats: latest chats as a table, busiest chats as bars, messages for the last 30 days as columns, messages by weekday as numbers',
  'everything at a glance: routine status as bars, tools per app as columns, messages for the last 30 days as a line, notifications by level as numbers, latest chats as a list',
  'automation report: each routine as a table, routine status as a ranking, notifications by level as numbers, the last 30 days as a line',
  'usage deep dive: messages by weekday as bars, busiest hours as a line, busiest chats as a table, the half year as a heat map, latest chats as a ranking',
]
/** One request to the decision model through the server: { ok, spec } or { ok: false, error }. Nothing is made up when it does not answer. */
function compose(words) {
  return fetch(`/api/ui?words=${encodeURIComponent(words)}`)
    .then((r) =>
      r.ok
        ? r.json()
        : Promise.reject(
            new Error(
              r.status === 404 ? 'this Zod server has no /api/ui yet: restart Zod' : `the server answered ${r.status}`,
            ),
          ),
    )
    .then((j) => (j?.ok ? j : { ok: false, error: j?.error || 'no answer' }))
    .catch((e) => ({ ok: false, error: String(e?.message || e) }))
}

/** What a built component is, in a few words: its kind and, for a form, the kind of answer of each question. */
const describe = (spec) =>
  spec.kind === 'form'
    ? `form of ${spec.fields.length}: ${spec.fields.map((f) => f.type).join(', ')}`
    : spec.kind === 'dashboard'
      ? `dashboard of ${spec.panels.length}: ${spec.panels.map((p) => p.view).join(', ')}`
      : `${spec.view} of ${spec.source}`

/** What the person asked for, read from how it is worded: a view of data, or questions. Only to mark a test result, never to build anything. */
const wanted = (q) =>
  /^\s*(show|list|chart|graph|how many|my |overview|weekly|health|when i|everything|automation|usage)/i.test(q)
    ? 'data'
    : 'form'

const P = {
  q: '',
  asked: '',
  res: null,
  err: '',
  all: false,
  n: 0,
  test: null, // { done, total, rows: [{ q, ok, text, ms }] } while or after every suggestion has been run
  onEnter() {
    this.run()
  },
  run() {
    const q = this.q.trim()
    if (!q) return
    this.asked = q
    this.err = ''
    compose(q).then((j) => {
      if (this.asked !== q) return
      this.err = j.ok ? '' : j.error
      this.res = j.ok ? { spec: j.spec, n: `play${++this.n}`, q, model: j.model } : null
      dirty()
    })
  },
  // every suggestion through the real decision model, three at a time, and what came out of each: for you to read, and to see which ones it cannot do
  runAll() {
    if (this.test && this.test.done < this.test.total) return
    this.test = { done: 0, total: TRY.length, rows: [] }
    const t = this.test
    let next = 0
    const worker = async () => {
      while (next < TRY.length) {
        const i = next++,
          q = TRY[i],
          t0 = performance.now(),
          j = await compose(q)
        t.rows[i] = {
          q,
          ok: j.ok && (j.spec.kind === wanted(q) || (wanted(q) === 'data' && j.spec.kind === 'dashboard')),
          text: j.ok ? describe(j.spec) : j.error,
          ms: Math.round(performance.now() - t0),
        }
        t.done++
        dirty()
      }
    }
    void Promise.all([worker(), worker(), worker()])
  },
}

function playground(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const foc = st.kb === 'field' && st.field?.obj === P
    if (foc || P.q)
      editText(P.q, x + 4, y + 18, { size: 22, weight: 500, fam: MONO, color: '#f1efe9', active: foc, maxW: w - 8 })
    else text('say what to ask or show', x + 4, y + 18, { size: 22, weight: 500, fam: MONO, color: '#6f6d68', nb: 1 })
    rect(x, y + 36, w, 2, foc ? '#e8b84a' : '#f1efe9', { opacity: foc ? 1 : 0.45 })
    hit(
      x,
      y,
      w,
      46,
      'jpin',
      () => {
        st.kb = 'field'
        st.field = { obj: P, key: 'q' }
        G.focusSink?.()
        dirty()
      },
      { kb: 'field', cur: 'text' },
    )
    let yy = y + 56
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: 'Build it', on: !!P.q.trim(), fn: () => P.run() },
        {
          label: P.err
            ? `The decision model did not answer (${P.err.slice(0, 120)}).`
            : P.res
              ? `Built by ${P.res.model || 'the decision model'} from “${P.res.q}”.`
              : 'Press Enter, or Build it.',
          dim: true,
          color: P.err ? '#c0605a' : undefined,
        },
      ],
      'jpa',
    )
    text('TRY', x, yy + 8, { size: 10.5, weight: 700, color: '#7d7b75', nb: 1 })
    let tx = x + 34
    ;(P.all ? TRY : TRY.slice(0, 6)).forEach((t, i) => {
      const id = `jpt${i}`,
        label = t.length > 46 ? `${t.slice(0, 45)}…` : t,
        tw = mw(label, 12.5)
      if (tx + tw > x + w && tx > x + 34) {
        tx = x + 34
        yy += 22
      }
      text(label, tx, yy + 8, { size: 12.5, color: H_(id) ? '#ffffff' : '#8c8a84', nb: 1 })
      if (H_(id)) rect(tx, yy + 17, tw, 1, '#ffffff', { opacity: 0.6 })
      hit(tx - 4, yy - 2, tw + 14, 20, id, () => {
        P.q = t
        P.run()
        dirty()
      })
      tx += tw + 18
    })
    yy += 24
    yy += hintLine(
      x,
      yy,
      w,
      [{ label: P.all ? 'Fewer ideas' : `More ideas (${TRY.length - 6})`, on: true, fn: () => (P.all = !P.all) }],
      'jpm',
    )
    yy += 6
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label:
            P.test && P.test.done < P.test.total
              ? `Testing… ${P.test.done} of ${P.test.total}`
              : `Test all ${TRY.length} with the decision model`,
          on: !P.test || P.test.done >= P.test.total,
          fn: () => P.runAll(),
        },
        ...(P.test?.done
          ? [{ label: `${P.test.rows.filter((r) => r?.ok).length} of ${P.test.done} came out as asked`, dim: true }]
          : []),
      ],
      'jpt',
    )
    if (P.test?.done)
      yy += listLines(
        x,
        yy,
        w,
        '',
        P.test.rows
          .map((r, i) => (r ? { r, i } : null))
          .filter(Boolean)
          .map(({ r }) => ({
            mark: r.ok ? '✓' : '✗',
            markColor: r.ok ? '#3fb97a' : '#e5534b',
            text: r.q.length > 56 ? `${r.q.slice(0, 55)}…` : r.q,
            sub: r.text.length > 44 ? `${r.text.slice(0, 43)}…` : r.text,
            subColor: r.ok ? undefined : '#c0605a',
          })),
        'jpr',
      )
    yy += 6
    if (P.res) {
      rect(x, yy, w, 1, '#33322f')
      yy += 18
      yy +=
        P.res.spec.kind === 'form'
          ? formView(x, yy, w, P.res.spec, P.res.n)
          : P.res.spec.kind === 'dashboard'
            ? dashboardView(x, yy, w, P.res.spec)
            : dataView(x, yy, w, P.res.spec)
    }
    return yy - y + 6
  })
}

function ui(b, X, c, width) {
  const j = json(b),
    spec = validateSpec(j)
  return plain(X, c, width, (x, y, w) => {
    if (!spec) return hintLine(x, y, w, [{ label: 'I could not draw that component.', dim: true }], 'uie')
    return spec.kind === 'form'
      ? formView(x, y, w, spec, j.n || 0)
      : spec.kind === 'dashboard'
        ? dashboardView(x, y, w, spec)
        : dataView(x, y, w, spec)
  })
}

/** Shows a spec in the chat as Zod's answer to `said`. */
function uiShow(spec, said) {
  const ok = validateSpec(spec)
  if (!ok) return note('danger', 'I could not draw that component.')
  const msgs = msgsOf(st.sel)
  msgs.push({ r: 'u', t: said, ts: Date.now(), local: true })
  msgs.push({ r: 'a', t: fence('zod-ui', ok), thinking: false, ts: Date.now() + 1, model: st.model, local: true })
  st.stick = true
  st.chatSc = Infinity
  dirty()
}

/** Asks Jev to compose a component from a few words (the server answers the Decisions API), then shows it. */
async function uiAsk(words, said) {
  note('info', 'Asking the decision model to build it…')
  try {
    const j = await fetch(`/api/ui?words=${encodeURIComponent(words)}`).then((r) => r.json())
    if (!j?.ok) return note('danger', j?.error || 'I could not build that.')
    uiShow(j.spec, said || `/ui ${words}`)
    note('success', `Built a ${j.spec.kind === 'form' ? 'form' : 'data view'} with ${j.model}.`)
  } catch (_e) {
    note('danger', 'I could not reach my server.')
  }
}

Object.assign(G, { uiShow, uiAsk })
Object.assign(G.viewBlocks, { 'zod-ui': ui, 'zod-jevui': playground })
