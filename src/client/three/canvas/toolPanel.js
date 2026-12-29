// The tool calls of one reply, drawn as ONE neat list: a single bordered panel with a row per call (status, what it did, its time), the rows
// separated by hairlines. A row opens in place to show what went in (a code box for a command, labelled rows for anything else) and what
// came out (plain monospace text, or the error in red).

import { dirty, H_, RUNNING, st } from './appState.js'
import { drawThumb, fitImage } from './chatImages.js'
import { COPIED_GREEN, justCopied } from './copyFeedback.js'
import { decisionBody, verbColor } from './decisionRow.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { G, V } from './shared.js'
import { byLine, groupModel, stepModel } from './stepModels.js'
import { asText, diffOf, inputOf, monoLines, outColor, parseJson, planCode, planResult } from './toolBodies.js'
import { drawKv, kvLayout } from './toolKv.js'
import { plainBody } from './toolPlain.js'
import { foldSteps } from './toolSteps.js'
import { toolHeadline, toolVerb } from './toolWords.js'

export const fmtDur = (ms) => {
  const n = Math.round(Number(ms) || 0)
  if (!n) return ''
  if (n < 1000) return `${n}ms`
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}s`
  return `${Math.floor(n / 60000)}m ${Math.round((n % 60000) / 1000)}s`
}

export const toolFailed = (r) =>
  r.status === 'error' || (unfinished(r) && !RUNNING.has(st.sel) && r.status === 'running')

// a call is loading only while the server is answering its chat: one left 'running' by a run that died is interrupted, never loading for ever
const unfinished = (r) => r.status === 'running' || (!r.status && r.result == null)
export const toolRunning = (r) => unfinished(r) && RUNNING.has(st.sel)

/** The folded line of a set of rows: what was done in plain words, how many failed and how long it took. */
export const headlineOf = (list) =>
  toolHeadline(list, {
    bad: list.filter(toolFailed).length,
    ms: list.reduce((t, r) => t + (Number(r.durationMs) || 0), 0),
    fmt: fmtDur,
  })

/** A reply with a great many calls: one quiet line that shows or hides their panels (always drawn, so an open list can be closed again). Returns the y below it. */
export function manyToolsLine(m, X, c, key, open) {
  const nT = m.tools.filter((r) => toolVerb(r).kind !== 'decision').length,
    tl = `${headlineOf(m.tools)}  ·  ${open ? 'Hide' : 'Show'}`
  icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, '#a3a19b', 1.6)
  text(tl, X + 20, c, { size: 12.5, color: H_(key) ? '#d3d1cb' : '#a3a19b' })
  hit(X, c - 11, mw(tl, 12.5) + 30, 22, key, () => {
    st.toolOpen ||= {}
    st.toolOpen[key] = !open
    dirty()
  })
  if (V.dry) st.navItems.push({ y: c, k: 't', t: `${nT} tool calls` })
  return c + 24
}

/** The tool calls of one reply as one panel. `c` is its top; returns where the next thing starts. `idp` keys the hit areas. */
export function toolPanel(list, X0, W0, c, idp) {
  const RH = 36,
    iwAll = W0 - 52,
    anyOpen = st.settings.openDetails === true, // folded unless the person turned "show the details" on
    // the calls folded into steps: one line per call (the decisions that led to it folded under it), and the same call again and again as one line with a count
    entries = []
  for (const f of foldSteps(list, toolVerb)) {
    if (f.type === 'row') entries.push({ i: f.index, decisions: f.decisions, indent: 0 })
    else if (f.type === 'decided') entries.push({ decided: f, indent: 0 })
    else {
      const key = `${st.sel}|${idp}g${f.start}`,
        open = st.toolOpen[key] != null ? !!st.toolOpen[key] : anyOpen
      entries.push({ head: f, key, open, indent: 0 })
      if (open) for (const s of f.steps) entries.push({ i: s.tool, decisions: s.decisions, indent: 16 })
    }
  }
  const maxMs = Math.max(1, ...list.map((r) => Number(r.durationMs) || 0)),
    rows = entries.map((e) => {
      if (e.head) {
        const ms = e.head.steps.map((q) => list[q.tool])
        const r = { name: 'group', durationMs: ms.reduce((t, x) => t + (Number(x.durationMs) || 0), 0) }
        return {
          r,
          head: true,
          count: e.head.count,
          tag: groupModel(ms), // one model, or how many when they differ
          tv: { verb: e.head.verb, subj: e.head.subj, mono: false, kind: 'group' },
          open: e.open,
          bad: ms.some(toolFailed),
          run: ms.some(toolRunning),
          okey: e.key,
          hid: `${idp}g${e.head.start}`,
          indent: 0,
          h: RH,
        }
      }
      if (e.decided) {
        // decisions with no call after them (the reply being written): the line opens straight to its sentences
        const f = e.decided,
          ds = f.decisions.map((i) => list[i]),
          okey = `${st.sel}|${idp}d${f.decisions[0]}`,
          open = st.toolOpen[okey] != null ? !!st.toolOpen[okey] : anyOpen,
          plain = open
            ? plainBody({
                r: {},
                a: {},
                w: W0 - 52,
                okey,
                id: `${idp}d${f.decisions[0]}`,
                decisions: ds,
                whyOnly: true,
              })
            : null
        return {
          r: { name: 'decided', durationMs: ds.reduce((t, x) => t + (Number(x.durationMs) || 0), 0) },
          tv: { verb: f.verb, subj: '', mono: false, kind: 'group' },
          open,
          bad: ds.some(toolFailed),
          run: ds.some(toolRunning),
          okey,
          hid: `${idp}d${f.decisions[0]}`,
          indent: 0,
          decidedRow: true,
          plain,
          h: RH + (plain ? plain.h + 8 : 0),
        }
      }
      const r = list[e.i],
        iw = iwAll - e.indent,
        W = W0 - e.indent
      const tv = toolVerb(r),
        okey = `${st.sel}|${idp}${e.i}`,
        open = st.toolOpen[okey] != null ? !!st.toolOpen[okey] : anyOpen, // folded by default; a click opens one, the setting opens them all
        bad = toolFailed(r),
        run = toolRunning(r),
        a = inputOf(r),
        lim = { all: !!st.toolOpen[`${okey}|all`], cut: { n: 0 } }, // all: every line is shown; cut counts what is long enough to be cut
        cmd = tv.kind === 'command' ? String((a && (a.command || a.cmd || a.script)) || '') : ''
      const generic = !['plan', 'command', 'edit', 'decision'].includes(tv.kind),
        ds = (e.decisions || []).map((i) => list[i])
      let inLines = [],
        inKv = null,
        plain = null,
        why = null,
        outLines = [],
        outKv = null,
        outTxt = ''
      let diff = null,
        term = null,
        plan = null
      if (open && tv.kind === 'decision') inKv = decisionBody(a, iw - 12)
      else if (open && tv.kind === 'plan') {
        const raw = bad ? r.detail || r.error || r.result || 'The call failed.' : run ? '' : r.detail || r.result
        plan = {
          code: planCode(a?.code, iw - 40, lim.all ? 100000 : 14, lim),
          res: planResult(raw, bad, run, iw - 28, lim),
        }
      } else if (open && generic) {
        const raw = bad ? r.detail || r.error || r.result || 'The call failed.' : run ? '' : r.detail || r.result
        plain = plainBody({
          r,
          a,
          said: `${tv.verb} ${tv.subj}`,
          bad,
          run,
          w: iw,
          lim,
          okey,
          id: `${idp}${e.i}`,
          raw,
          parsed: parseJson(raw),
          decisions: ds,
          by: byLine(r),
        })
      } else if (open) {
        if (tv.kind === 'edit') diff = diffOf(a, iw - 12, lim)
        if (cmd) inLines = monoLines(`$ ${cmd}`, iw - 12, 14, lim)
        else if (!diff) inKv = kvLayout(a, iw - 12, 'No input', lim)
        const raw = bad ? r.detail || r.error || r.result || 'The call failed.' : run ? '' : r.result,
          parsed = parseJson(raw)
        if (cmd && !run && parsed && typeof parsed.output === 'string') {
          // a command and what it printed, as one terminal: the command, its exit code at the right, then the output line by line
          term = { code: parsed.exitCode ?? null, lines: monoLines(parsed.output || '(no output)', iw - 12, 24, lim) }
        } else if (parsed) outKv = kvLayout(parsed, iw - 12, 'No output', lim)
        else {
          // plain text stays plain (a command's own output); anything structured is shown as labelled rows instead
          outTxt = asText(raw)
          outLines = monoLines(outTxt || (run ? 'Waiting for the result…' : 'No output'), iw, 16, lim)
        }
      }
      if (open && !generic && (ds.length || r.by))
        why = plainBody({ r, a, w: iw, okey, id: `${idp}${e.i}`, decisions: ds, foldOnly: true, by: byLine(r) })
      const codeH =
          open && !plain
            ? plan
              ? 24 + plan.code.length * 18 + 8
              : term
                ? 20 + inLines.length * 18 + 8 + term.lines.length * 18 + 8
                : diff
                  ? diff.length * 18 + 20
                  : cmd
                    ? inLines.length * 18 + 20
                    : inKv.h + 18
            : 0,
        outH = plan ? 30 + plan.res.lines.length * 18 : term ? -8 : outKv ? outKv.h + 18 : outLines.length * 18 + 4,
        imgBox = open && r.image?.url ? fitImage(r.image.url, Math.min(W - 24, 460), 260) : null, // a picture the tool returned (a screenshot), in its own proportions
        imgH = imgBox ? imgBox.h + 16 : 0,
        moreH = open && !plain && lim.cut.n ? 30 : 0, // the Show more / Show less line, when something is long enough to be cut
        whyH = why ? why.h + 8 : 0,
        // a plain step is its own block; the others (a command, a script, an edit) keep their boxes, with the decisions folded under them
        imgY = plain ? RH + 4 + plain.h + 6 : RH + 2 + 6 + codeH + 8 + outH + 8,
        bodyH = open ? (plain ? 4 + plain.h + imgH : 6 + codeH + 8 + outH + 12 + imgH + moreH) + whyH : 0
      return {
        r,
        tv,
        count: e.count || 1,
        tag: stepModel(r), // the model that caused it, in its short name (none for an older chat)
        hid: `${idp}${e.i}`,
        indent: e.indent,
        open,
        bad,
        run,
        cmd,
        inLines,
        inKv,
        plain,
        why,
        whyH,
        imgY,
        outLines,
        outKv,
        outTxt,
        diff,
        term,
        plan,
        okey,
        codeH,
        outH,
        imgH,
        imgBox,
        lim,
        moreH,
        h: RH + bodyH,
      }
    }),
    H = rows.reduce((t, q) => t + q.h, 0)
  let y = c
  rows.forEach((q) => {
    const { r, tv, open, bad, run } = q,
      X = X0 + q.indent,
      W = W0 - q.indent,
      cy = y + RH / 2,
      id = q.hid,
      hv = H_(id)
    const vw = text(tv.verb, X + 18, cy, { size: 13.5, color: verbColor(tv) })
    const dur = run ? '' : fmtDur(r.durationMs || (r.endedAt && r.startedAt ? r.endedAt - r.startedAt : 0))
    let right = X + W - 34 - (dur ? mw(dur, 12) + 64 : 0) - (r.image?.url ? 40 : 0)
    // how it went, in words (no dots): a loader while it runs, then "done" or "failed" in a quiet colour
    if (run) {
      text(G.brl('orbit'), right, cy, { size: 13, fam: MONO, color: '#e8b84a', align: 'r' })
      right -= 28
    } else {
      const word = bad ? 'failed' : 'done'
      text(word, right, cy, { size: 11.5, color: bad ? '#e5857d' : '#6fa886', align: 'r' })
      right -= mw(word, 11.5) + 14
    }
    if (q.tag) {
      // the model behind it, small and quiet, just before the time
      text(q.tag, right, cy, { size: 11.5, color: '#77756f', align: 'r' })
      right -= mw(q.tag, 11.5) + 12
    }
    if (q.count > 1) {
      // the same call again and again, as one line: how many times
      const chip = `×${q.count}`
      text(chip, right, cy, { size: 12, weight: 600, color: '#a3a19b', align: 'r' })
      right -= mw(chip, 12, 600) + 12
    }
    let subj = tv.subj
    while (subj.length > 4 && mw(subj, 13.5, 500, tv.mono ? MONO : undefined) > right - (X + 18 + vw + 10))
      subj = subj.slice(0, -2)
    if (subj !== tv.subj) subj += '…'
    text(subj, X + 18 + vw + 10, cy, {
      size: 13.5,
      weight: 500,
      fam: tv.mono ? MONO : undefined,
      color: bad ? '#f0a9a4' : hv || open ? '#f1efe9' : '#cfcdc7',
    })
    if (dur) {
      // a small bar says how long it took next to the slowest call
      const bw = Math.max(4, Math.round(((Number(r.durationMs) || 0) / maxMs) * 40))
      text(dur, X + W - 34, cy, { size: 12, color: '#a3a19b', align: 'r' })
      rect(X + W - 34 - mw(dur, 12) - 12 - 40, cy - 1.5, 40, 3, '#262625')
      rect(X + W - 34 - mw(dur, 12) - 12 - 40, cy - 1.5, bw, 3, bad ? '#e5534b' : '#3fb97a', { opacity: 0.8 })
    }
    text(open ? '−' : '+', X + W - 14, cy, { size: 15, color: hv ? '#ffffff' : '#6f6d68', align: 'c', nb: 1 })
    hit(X, y, W, RH, id, () => {
      st.toolOpen[q.okey] = !open
      dirty()
    })
    // a screenshot or picture the tool returned: a small preview at the end of the row (a press opens it full size)
    if (r.image?.url) drawThumb(r.image, right + 4, cy - 12, 34, 24, `${id}t`, 6)
    if (run) dirty()
    if (open && q.plain) q.plain.draw(X + 18, y + RH + 4)
    else if (open && !q.head && !q.decidedRow) {
      const bx = X + 12,
        bw2 = W - 24,
        by = y + RH + 2
      rect(bx, by, bw2, q.codeH, '#171716', { r: 4 })
      const copyOf = q.plan ? q.r.args?.code : q.cmd
      if (copyOf) {
        const cid = `${id}cp`
        const did = justCopied(cid)
        icon(
          did ? 'check' : 'copy',
          bx + bw2 - 18,
          by + 14,
          12,
          did ? COPIED_GREEN : H_(cid) ? '#f1efe9' : '#6f6d68',
          did ? 1.8 : 1.5,
        )
        hit(bx + bw2 - 32, by + 3, 28, 24, cid, () => {
          G.copyText(String(copyOf))
        })
      }
      if (q.plan) {
        text('PLAN', bx + 14, by + 14, { size: 10.5, weight: 700, color: '#6f6d68' })
        q.plan.code.forEach((segs, k) => {
          let cx = bx + 14
          const ly = by + 34 + k * 18
          for (const [t, col] of segs) {
            text(t, cx, ly, { size: 12.5, fam: MONO, color: col })
            cx += mw(t, 12.5, 400, MONO)
          }
        })
        const lastSeg = q.plan.code.at(-1)?.[0]?.[0] || ''
        if (/^Show all \d+ lines$/.test(lastSeg) && !st.toolOpen[`${q.okey}|all`])
          hit(bx, by + 34 + (q.plan.code.length - 1) * 18 - 12, bw2, 18, `${id}all`, () => {
            st.toolOpen[`${q.okey}|all`] = true
            dirty()
          })
      } else if (q.term) {
        q.inLines.forEach((ln, k) => {
          text(ln, bx + 14, by + 18 + k * 18, { size: 12.5, fam: MONO, color: '#8fe08a' })
        })
        if (q.term.code != null) {
          const bad0 = Number(q.term.code) !== 0
          text(`exit ${q.term.code}`, bx + bw2 - 14, by + 18, {
            size: 12,
            fam: MONO,
            color: bad0 ? '#f0a9a4' : '#6fd08a',
            align: 'r',
          })
        }
        const ty = by + 18 + q.inLines.length * 18 + 8
        q.term.lines.forEach((ln, k) => {
          text(ln, bx + 14, ty + k * 18, { size: 12.5, fam: MONO, color: outColor(ln, false) })
        })
      } else if (q.diff) {
        q.diff.forEach((d, k) => {
          const ry = by + 8 + k * 18
          if (d.sign === '-') rect(bx + 6, ry, bw2 - 12, 18, '#3a1d1d')
          else if (d.sign === '+') rect(bx + 6, ry, bw2 - 12, 18, '#1b3324')
          text(d.sign === ' ' ? '' : d.sign, bx + 14, ry + 9, {
            size: 12.5,
            fam: MONO,
            color: d.sign === '-' ? '#f0a9a4' : '#6fd08a',
          })
          text(d.s, bx + 30, ry + 9, {
            size: 12.5,
            fam: MONO,
            color: d.dim ? '#6f6d68' : d.sign === '-' ? '#f0c4c0' : d.sign === '+' ? '#bfeacb' : '#a3a19b',
          })
        })
      } else if (q.cmd)
        q.inLines.forEach((ln, k) => {
          text(ln, bx + 14, by + 18 + k * 18, { size: 12.5, fam: MONO, color: '#8fe08a' })
        })
      else {
        drawKv(q.inKv, bx + 14, by + 22, { key: '#a3a19b', val: (row) => ({ color: row.dim ? '#a3a19b' : '#e3e1db' }) })
      }
      const oy = by + q.codeH + 8
      if (q.plan) {
        const res = q.plan.res
        rect(bx, oy, bw2, q.outH, res.bad ? '#241d1c' : '#171716', { r: 4 })
        text(res.head.toUpperCase(), bx + 14, oy + 14, {
          size: 10.5,
          weight: 700,
          color: res.bad ? '#b98a86' : '#6f6d68',
        })
        res.lines.forEach((ln, k) => {
          text(ln.t, bx + 14, oy + 34 + k * 18, { size: 12.5, fam: MONO, color: ln.c })
        })
      } else if (q.term) {
        /* the terminal box above already shows what it printed */
      } else if (q.outKv) {
        // structured output: its own box, one labelled row per field; an error is tinted, with the reason first and brightest
        rect(bx, oy, bw2, q.outH, bad ? '#241d1c' : '#171716', { r: 4 })
        drawKv(q.outKv, bx + 14, oy + 22, {
          key: bad ? '#b98a86' : '#a3a19b',
          val: (row) => {
            const main = row.k === 'error' || row.k === 'message'
            return {
              weight: bad && main ? 600 : 400,
              color: bad ? (main ? '#f4b4af' : '#c9a09c') : row.dim ? '#a3a19b' : '#e3e1db',
            }
          },
        })
      } else
        q.outLines.forEach((ln, k) => {
          text(ln, bx + 14, oy + 14 + k * 18, {
            size: 12.5,
            fam: MONO,
            color: bad ? '#f0a9a4' : q.outTxt ? '#a3a19b' : '#6f6d68',
          })
        })
    }
    if (open && q.why) q.why.draw(X + 18, y + q.h - q.why.h - 4) // the decisions behind a command, a script or an edit
    if (open && q.moreH) {
      const mid = `${id}m`,
        label = q.lim.all ? 'Show less' : 'Show more',
        my = y + q.h - 22 - (q.whyH || 0)
      text(label, X + 26, my, { size: 12.5, weight: 600, color: H_(mid) ? '#a9c7ff' : '#7aa7ff' })
      icon(q.lim.all ? 'chevU' : 'chevD', X + 26 + mw(label, 12.5, 600) + 12, my, 10, '#7aa7ff', 1.6)
      hit(X + 12, my - 12, mw(label, 12.5, 600) + 40, 24, mid, () => {
        st.toolOpen[`${q.okey}|all`] = !q.lim.all
        dirty()
      })
    }
    if (open && q.imgBox) drawThumb(r.image, X + 12, y + q.imgY, q.imgBox.w, q.imgBox.h, `${id}p`, 12)
    y += q.h
  })
  return c + H + 20
}
