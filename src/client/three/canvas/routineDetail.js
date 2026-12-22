import { actBtn } from './agentBlocks.js'
import { dirty, H_, st } from './appState.js'
import { LIVE, liveRt, toast } from './chatActions.js'
import { codeLine } from './composerAndMarkdown.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { badge, fmtDay, ghHeader, inputBox, listRow, pTabs, segCtl, srcBox } from './pageWidgets.js'
import { MONO } from './renderCore.js'
import { hash6, rtCalls, rtPlan, rtRead } from './routinePlan.js'
import { runRoutine, stCol, stIc, whenText } from './routinesPage.js'
import { G, V } from './shared.js'

function drawRoutineDetail(x, w, y, r) {
  r.rev = r.rev || 1
  st.rdTab = st.rdTab || 'Program'
  const last = st.runs.find((z) => z.rid === r.id),
    code = String(r.script || ''),
    hs = hash6(code),
    kind = code ? 'Script · no model' : 'Goal · asks the agent'
  text('‹  Routines', x, y + 10, { size: 13, color: H_('rtback') ? '#ffffff' : '#8c8a84' })
  hit(x - 6, y - 6, 100, 30, 'rtback', () => {
    st.rtSel = null
    st.rtPlan = null
    dirty()
  })
  y += 34
  text(r.title, x, y + 14, { size: 24, weight: 600, color: '#f1efe9' })
  y += 36
  let bx = x
  bx += badge(bx, y + 9, kind.toUpperCase(), code ? '#4ec27a' : '#d99a1f') + 8
  bx += badge(bx, y + 9, 'BUILT BY ZOD', '#8c8a84') + 8
  bx += badge(bx, y + 9, `REVISION ${r.rev}`, '#8c8a84') + 8
  if (last) badge(bx, y + 9, last.status.toUpperCase(), stCol(last.status))
  y += 30
  text(whenText(r) + (r.on ? '' : '  ·  paused'), x, y + 8, { size: 13, color: '#8c8a84' })
  y += 30
  bx = x
  bx += actBtn(bx, y, 'Run', 'primary', 'rdrun', () => runRoutine(r)) + 8
  bx += actBtn(bx, y, 'Plan first', 'ghost', 'rdplan', () => rtPlan(r)) + 8
  bx +=
    actBtn(bx, y, r.on ? 'Pause' : 'Resume', 'ghost', 'rdpause', () => {
      r.on = !r.on
      if (LIVE) liveRt('toggle', r)
      V.persist()
      dirty()
    }) + 8
  if (last && last.status === 'failed')
    bx +=
      actBtn(bx, y, 'Accept fix', 'ghost', 'rdacc', () => {
        last.status = 'ok'
        last.result = 'Fix accepted'
        V.persist()
        toast('Fix accepted')
        dirty()
      }) + 8
  if (w >= 560 || bx + 70 < x + w)
    actBtn(x + w - (mw('Delete', 13, 500) + 28), y, 'Delete', 'ghost', 'rddel', () =>
      G.confirmAct(`rddel${r.id}`, () => {
        st.routines = st.routines.filter((z) => z !== r)
        st.rtSel = null
        if (LIVE) liveRt('remove', r)
        V.persist()
        dirty()
      }),
    )
  y += 52
  if (st.rtPlan && st.rtPlan.rid === r.id) {
    const p = st.rtPlan,
      wait = p.items.filter((i) => i.state === 'waiting'),
      hh = 64 + Math.max(1, p.items.length) * 26 + (wait.length ? 50 : 6)
    rect(x, y, w, hh, '#202020', { r: 12, stroke: '#2a2a28' })
    text('PLAN  ·  dry run, nothing changed', x + 18, y + 22, { size: 10.5, weight: 700, color: '#e8b84a' })
    text(
      wait.length
        ? `${wait.length} call${wait.length > 1 ? 's' : ''} need your grant before this can run alone.`
        : 'Everything it would do is already allowed.',
      x + 18,
      y + 44,
      { size: 13, color: '#c9c7c1' },
    )
    p.items.forEach((it, i) => {
      const cy = y + 70 + i * 26
      disc(x + 24, cy, 4, it.state === 'waiting' ? '#d99a1f' : '#4ec27a')
      text(it.call, x + 38, cy, { size: 12.5, fam: MONO, color: '#e3e1db' })
      text(it.state === 'reads' ? 'reads only' : it.state === 'granted' ? 'granted' : 'waiting', x + w - 18, cy, {
        size: 12,
        color: it.state === 'waiting' ? '#e0b96a' : '#8c8a84',
        align: 'r',
      })
    })
    if (wait.length)
      actBtn(x + 18, y + hh - 46, `Grant ${wait.length} for this script`, 'primary', 'rdgrant', () => {
        r.grants = (r.grants || []).concat(wait.map((i) => i.call))
        V.persist()
        rtPlan(r)
        toast(`Granted for script ${hs}`)
      })
    y += hh + 30
  }
  y =
    pTabs(x, y, ['Program', 'Runs', 'Revisions'], st.rdTab, 'rdt', (t) => {
      st.rdTab = t
      st.pageSc = 0
      dirty()
    }) + 14
  if (st.rdTab === 'Program') {
    {
      const nar = w < 520,
        ab = mw('Ask Zod', 13, 500) + 40,
        hh = nar ? 100 : 52
      rect(x, y, w, hh, '#202020', { r: 12, stroke: '#2a2a28' })
      icon('ask', x + 24, y + 26, 16, '#e8b84a', 1.4)
      G.wrap('Zod wrote this program. To change it, ask Zod.', w - 70, 13).forEach((l, i) => {
        text(l, x + 48, y + 26 + i * 18, { size: 13, color: '#c9c7c1' })
      })
      actBtn(nar ? x + 16 : x + w - ab, nar ? y + 54 : y + 10, 'Ask Zod', 'ghost', 'rdask', () => {
        st.input = `Change the routine “${r.title}”: `
        st.view = 'chat'
        st.kb = 'input'
        G.focusSink()
        dirty()
      })
      y += hh + 20
    }
    y = ghHeader(x, w, y, 'GOAL', '')
    const gl = G.wrap(r.goal || '', w, 14)
    gl.forEach((l, i) => {
      text(l, x, y + 10 + i * 21, { size: 14, color: '#d3d1cb' })
    })
    y += gl.length * 21 + 22
    y = ghHeader(
      x,
      w,
      y,
      code
        ? 'PROGRAM  ·  JavaScript, an async function of input'
        : 'NO PROGRAM YET  ·  the agent works the goal out each time',
      code ? `script ${hs}` : '',
    )
    if (code) {
      y += srcBox(x, y, w, code, 'rdsrc') + 22
    } else {
      text('Ask Zod to turn this goal into a program. Then every run is free.', x, y + 12, {
        size: 13,
        color: '#8c8a84',
      })
      y += 40
    }
    const con = r.contract || { input: '{ "type": "object", "properties": {} }', output: '{ "type": "string" }' }
    const two = w >= 560,
      cw = two ? (w - 12) / 2 : w
    y = ghHeader(x, w, y, 'CONTRACT  ·  what goes in and what comes out', '')
    ;[
      ['Input', con.input],
      ['Output', con.output],
    ].forEach(([lab, js], i) => {
      const cx2 = two ? x + i * (cw + 12) : x,
        cy = two ? y : y + i * 92
      rect(cx2, cy, cw, 80, '#171716', { r: 12, stroke: '#2a2a28' })
      text(lab.toUpperCase(), cx2 + 16, cy + 20, { size: 10.5, weight: 700, color: '#8c8a84' })
      codeLine(js.slice(0, Math.floor((cw - 32) / 7.4)), cx2 + 16, cy + 48)
    })
    y += (two ? 80 : 172) + 22
    y = ghHeader(x, w, y, `IT MAY CALL  ·  grants are tied to script ${hs}`, '')
    const calls = rtCalls(r)
    if (!calls.length) {
      text('It calls nothing.', x, y + 10, { size: 13, color: '#8c8a84' })
      y += 34
    }
    calls.forEach((g) => {
      const ro = rtRead(g),
        on = ro || (r.grants || []).includes(g)
      rect(x, y, w, 48, '#202020', { r: 12, stroke: '#2a2a28' })
      text(g, x + 18, y + 24, { size: 13, fam: MONO, color: '#e3e1db' })
      if (ro) text('reads only', x + w - 18, y + 24, { size: 12, color: '#8c8a84', align: 'r' })
      else {
        G.toggle(
          x + w - 52,
          y + 24,
          on,
          `gr${g}`,
          () => {
            r.grants = on ? r.grants.filter((z) => z !== g) : (r.grants || []).concat(g)
            V.persist()
            dirty()
          },
          G.GOLD,
        )
      }
      y += 56
    })
    const comp = code.match(/zod\.routines\.call\(\{?\s*['"]?([\w-]+)/g) || []
    if (comp.length) {
      y = ghHeader(x, w, y + 8, 'IT CALLS OTHER ROUTINES', '')
      comp.forEach((c) => {
        text(c.replace(/zod\.routines\.call\(\{?\s*/, ''), x + 4, y + 10, { size: 13, fam: MONO, color: '#c9c7c1' })
        y += 26
      })
    }
    y = ghHeader(x, w, y + 14, 'WHEN IT RUNS', '')
    const modes = [
      ['manual', 'By hand'],
      ['once', 'Once'],
      ['interval', 'Every few min'],
      ['daily', 'Daily'],
      ['weekdays', 'Weekdays'],
      ['weekly', 'Weekly'],
      ['event', 'On an event'],
    ]
    let xx = x
    modes.forEach(([v, lab]) => {
      const cwid = mw(lab, 13.5, 500) + 26
      if (xx + cwid > x + w) {
        xx = x
        y += 34
      }
      xx +=
        G.chip(xx, y + 10, lab, r.mode === v, `rm${v}`, () => {
          r.mode = v
          if (!r.time && ['once', 'daily', 'weekdays', 'weekly'].includes(v)) r.time = '09:00'
          V.persist()
          dirty()
        }) + 4
    })
    y += 40
    if (['once', 'daily', 'weekdays', 'weekly'].includes(r.mode)) {
      text('Time', x, y + 19, { size: 13, color: '#8c8a84' })
      inputBox(x + 50, y, 110, r, 'time', '09:00', false, 'rtime')
      y += 50
    }
    if (r.mode === 'interval') {
      segCtl(
        x + Math.min(w, 340),
        y + 14,
        [
          [5, '5 min'],
          [15, '15 min'],
          [60, '1 hour'],
          [360, '6 hours'],
        ],
        r.every || 60,
        'rev',
        (v) => {
          r.every = v
          V.persist()
          dirty()
        },
      )
      y += 40
    }
    return y + 30
  }
  if (st.rdTab === 'Runs') {
    const rs = st.runs.filter((z) => z.rid === r.id).slice(0, 12)
    if (!rs.length) {
      text('No runs yet.', x, y + 14, { size: 13.5, color: '#8c8a84' })
      return y + 50
    }
    rs.forEach((z) => {
      y += listRow(x, y, w, {
        id: `rl${z.id}`,
        tile: ['', stCol(z.status), stIc(z.status)],
        title: `${fmtDay(z.t)}  ·  ${z.result}`,
        sub:
          z.ms +
          ' ms  ·  ' +
          z.calls.length +
          ' call' +
          (z.calls.length === 1 ? '' : 's') +
          (z.calls.length ? `  ·  ${z.calls.join(', ')}` : ''),
        h: 60,
      })
    })
    return y + 30
  }
  const revs = Array.from({ length: r.rev }, (_, i) => r.rev - i)
  revs.forEach((n, i) => {
    y += listRow(x, y, w, {
      id: `rv${n}`,
      tile: ['', i ? '#6a6965' : '#4ec27a', i ? 'retry' : 'checkc'],
      title: `Revision ${n}${i ? '' : '  ·  current'}`,
      sub: n === 1 ? 'Written by Zod from your goal' : 'Changed by Zod when you asked',
      h: 58,
      right: (rx, cy) => {
        if (!i) return 0
        const bw = actBtn(rx - (mw('Restore', 13, 500) + 28), cy - 16, 'Restore', 'ghost', `rvr${n}`, () => {
          r.rev = n
          V.persist()
          toast(`Restored revision ${n}`)
          dirty()
        })
        return bw + 10
      },
    })
  })
  text('Every change Zod makes is saved here, so you can go back.', x, y + 14, { size: 12.5, color: '#8c8a84' })
  return y + 50
}

Object.assign(G, { drawRoutineDetail })
