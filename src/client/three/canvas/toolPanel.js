// The tool calls of one reply, drawn as ONE neat list: a single bordered panel with a row per call (status, what it did, its time), the rows
// separated by hairlines. A row opens in place to show what went in (a code box for a command, labelled rows for anything else) and what
// came out (plain monospace text, or the error in red).

import { dirty, H_, RUNNING, st } from './appState.js'
import { drawThumb, fitImage } from './chatImages.js'
import { COPIED_GREEN, justCopied } from './copyFeedback.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { codeSegs } from './markdownParser.js'
import { MONO } from './renderCore.js'
import { G, V } from './shared.js'
import { wrap } from './uiControls.js'
import { cutColumns } from './wideText.js'

export const fmtDur = (ms) => {
  const n = Math.round(Number(ms) || 0)
  if (!n) return ''
  if (n < 1000) return `${n}ms`
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}s`
  return `${Math.floor(n / 60000)}m ${Math.round((n % 60000) / 1000)}s`
}

const toolTitle = (r) => {
  const t = String(r.doing || r.name || 'Working').replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export const toolFailed = (r) =>
  r.status === 'error' || (unfinished(r) && !RUNNING.has(st.sel) && r.status === 'running')

// a call is loading only while the server is answering its chat: one left 'running' by a run that died is interrupted, never loading for ever
const unfinished = (r) => r.status === 'running' || (!r.status && r.result == null)
export const toolRunning = (r) => unfinished(r) && RUNNING.has(st.sel)

/** An input or output as labelled rows instead of raw JSON: "key  value" pairs, nested keys joined with ›, lists joined with commas. */
function kvPairs(v, prefix = '', out = [], depth = 0) {
  if (v == null) return out
  if (typeof v === 'string') {
    const q = v.trim()
    if ((q[0] === '{' || q[0] === '[') && depth === 0)
      try {
        return kvPairs(JSON.parse(q), prefix, out, depth)
      } catch {}
    out.push([prefix, v])
  } else if (Array.isArray(v)) {
    if (v.every((x) => x == null || typeof x !== 'object'))
      out.push([prefix, v.map((x) => String(x)).join(', ') || '(empty list)'])
    else v.forEach((x, i) => kvPairs(x, `${prefix}${prefix ? ' ' : ''}${i + 1}`, out, depth + 1))
  } else if (typeof v === 'object') {
    const ks = Object.keys(v)
    if (!ks.length) out.push([prefix, '(empty)'])
    for (const key of ks)
      if (!(key === 'note' && depth === 0)) kvPairs(v[key], prefix ? `${prefix} › ${key}` : key, out, depth + 1) // `note` is for the model
  } else out.push([prefix, String(v)])
  return out
}

function kvLayout(v, w, empty, lim) {
  const pairs = kvPairs(v)
  if (!pairs.length) return { rows: [{ k: '', lines: [empty], dim: true }], h: 18, kw: 0 }
  const shown = lim?.all ? pairs : pairs.slice(0, 14),
    kw = pairs.some((q) => q[0]) ? Math.min(150, Math.max(...shown.map((q) => mw(q[0], 12.5))) + 16) : 0,
    rows = shown.map(([k, val]) => {
      let lines = []
      for (const ln of String(val).split('\n')) lines = lines.concat(wrap(ln || ' ', w - kw, 13))
      if (lines.length > 8) {
        if (lim) lim.cut.n++
        if (!lim?.all) lines = [...lines.slice(0, 7), `… ${lines.length - 7} more lines`]
      }
      return { k, lines }
    })
  if (pairs.length > 14 && lim) lim.cut.n++
  if (pairs.length > shown.length) rows.push({ k: '', lines: [`+ ${pairs.length - shown.length} more`], dim: true })
  return { rows, kw, h: rows.reduce((t, q) => t + q.lines.length * 18 + 6, 0) }
}

/** What a call did, in words: a verb ("Ran", "Read", "Edited", "Searched", "Fetched", "Used"), what it was done to, and its kind for the summary. */
/** What a plan is called in the list: its first comment (the model says what it is for there), else its first line. */
const planTitle = (code) => {
  const lines = String(code || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const c = lines.find((l) => l.startsWith('//'))
  return (c ? c.replace(/^\/\/\s*/, '') : lines[0] || 'plan').slice(0, 120)
}

const isPlan = (r) => {
  const n = String(r.args?.tool || r.name || '').toLowerCase()
  return n === 'routine_run' || (typeof r.args?.code === 'string' && /\bzod\./.test(r.args.code))
}

function toolVerb(r) {
  const n = String(r.args?.tool || r.name || '').toLowerCase(),
    a = r.args && typeof r.args === 'object' ? r.args : {},
    one = (v) => String(v == null ? '' : v).split('\n')[0]
  if (n === 'decision')
    return { verb: a.verb || 'Decided', subj: one(a.decision).replace(/^Chose to /, ''), mono: false, kind: 'decision' } // a step of the decision model, not a tool
  if (isPlan(r)) return { verb: 'Plan', subj: planTitle(a.code), mono: false, kind: 'plan' }
  if (/(^|_)(terminal|run_command|bash|shell|exec)/.test(n) || a.command || a.cmd)
    return { verb: 'Ran', subj: one(a.command || a.cmd || a.script || toolTitle(r)), mono: true, kind: 'command' }
  if (/(^|_)(read|view|cat)(_|$)/.test(n) && (a.path || a.file))
    return {
      verb: 'Read',
      subj: String(a.path || a.file)
        .split('/')
        .pop(),
      mono: true,
      kind: 'file',
    }
  if (/(write|edit|patch|replace|append)/.test(n) && (a.path || a.file))
    return {
      verb: 'Edited',
      subj: String(a.path || a.file)
        .split('/')
        .pop(),
      mono: true,
      kind: 'edit',
    }
  if (/search/.test(n) && (a.query || a.q))
    return { verb: 'Searched', subj: one(a.query || a.q), mono: false, kind: 'search' }
  if (/(fetch|browser|navigate|open_url)/.test(n) && (a.url || a.href))
    return { verb: 'Fetched', subj: one(a.url || a.href), mono: true, kind: 'page' }
  return { verb: 'Used', subj: toolTitle(r), mono: false, kind: 'tool' }
}

const KIND_WORD = {
  decision: ['made a decision', 'made {n} decisions'],
  plan: ['ran a plan', 'ran {n} plans'],
  command: ['ran a command', 'ran {n} commands'],
  file: ['read a file', 'read {n} files'],
  edit: ['edited a file', 'edited {n} files'],
  search: ['searched the web', 'searched the web {n} times'],
  page: ['fetched a page', 'fetched {n} pages'],
  tool: ['used a tool', 'used {n} tools'],
}

/** "Ran a command, read 2 files" */
export function toolSummary(list) {
  const by = new Map()
  for (const r of list) by.set(toolVerb(r).kind, (by.get(toolVerb(r).kind) || 0) + 1)
  const parts = [...by].map(([k, n]) => (n === 1 ? KIND_WORD[k][0] : KIND_WORD[k][1].replace('{n}', n)))
  const t = parts.join(', ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** A reply with a great many calls: one quiet line that shows or hides their panels (always drawn, so an open list can be closed again). Returns the y below it. */
export function manyToolsLine(m, X, c, key, open) {
  const anyRun = m.tools.some(toolRunning),
    nT = m.tools.length,
    tl = `${anyRun ? 'Working: ' : ''}${toolSummary(m.tools)}  ·  ${nT} calls  ·  ${open ? 'Hide' : 'Show'}`
  icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, '#8c8a84', 1.6)
  text(tl, X + 20, c, { size: 12.5, color: H_(key) ? '#d3d1cb' : '#8c8a84' })
  hit(X, c - 11, mw(tl, 12.5) + 30, 22, key, () => {
    ;(st.toolOpen ||= {})[key] = !open
    dirty()
  })
  if (V.dry) st.navItems.push({ y: c, k: 't', t: `${nT} tool calls` })
  return c + 24
}

/** Monospace text wrapped to a width, cut to `max` lines with a count of what is hidden. */
function monoLines(txt, w, max, lim) {
  const out = []
  const per = Math.max(10, Math.floor(w / 7.4))
  for (const ln of String(txt).split('\n')) out.push(...cutColumns(ln, per))
  if (out.length > max) {
    if (lim) lim.cut.n++
    if (!lim?.all) {
      const hidden = out.length - max
      out.length = max
      out.push(`… ${hidden} more line${hidden === 1 ? '' : 's'}`)
    }
  }
  return out
}

/** A value that is JSON (an object, or a string holding an object or list) as the parsed value; anything else is null. */
const parseJson = (v) => {
  if (v && typeof v === 'object') return v
  if (typeof v !== 'string') return null
  const q = v.trim()
  if (q[0] !== '{' && q[0] !== '[') return null
  try {
    const j = JSON.parse(q)
    return j && typeof j === 'object' ? j : null
  } catch {
    // a result cut short in the middle keeps the pairs that were whole: {"a":["x"],"b":"text… -> a, b
    const got = {}
    for (const m of q.matchAll(/"([\w-]+)":("(?:[^"\\]|\\.)*"|\[[^\]]*\]|-?\d+(?:\.\d+)?|true|false|null)/g))
      try {
        got[m[1]] = JSON.parse(m[2])
      } catch {
        /* a piece that did not parse is left out */
      }
    return Object.keys(got).length ? got : null
  }
}

const asText = (v) => {
  if (v == null || v === '') return ''
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v, null, 2)
  } catch {
    return String(v)
  }
}

/** The input as the call's own words: `tool` (which function the agent called) is the title already, so it is left out of the rows. */
const inputOf = (r) => {
  const a = r.args
  if (!a || typeof a !== 'object' || Array.isArray(a)) return a
  const { tool: _t, ...rest } = a
  return rest
}

/** The lines a write or an edit changes, as a diff: "-" lines for what went, "+" lines for what came, a few untouched lines kept as they are. */
function diffOf(a, w, lim) {
  if (!a || typeof a !== 'object') return null
  const pick = (...ks) => ks.map((k) => a[k]).find((v) => typeof v === 'string')
  const out = []
  const push = (sign, txt, max = 40) => {
    const lines = String(txt).replace(/\n$/, '').split('\n')
    const per = Math.max(12, Math.floor((w - 40) / 7.4))
    const cap = lim?.all ? lines.length : max
    for (const ln of lines.slice(0, cap))
      for (let i = 0; i < Math.max(1, ln.length); i += per) out.push({ sign, s: ln.slice(i, i + per) })
    if (lines.length > max && lim) lim.cut.n++
    if (lines.length > cap) out.push({ sign: ' ', s: `… ${lines.length - cap} more lines`, dim: true })
  }
  const edits = Array.isArray(a.edits) ? a.edits : [a]
  let any = false
  for (const e of edits) {
    const was =
      e && typeof e === 'object'
        ? typeof e.old_string === 'string'
          ? e.old_string
          : typeof e.oldText === 'string'
            ? e.oldText
            : typeof e.old === 'string'
              ? e.old
              : typeof e.find === 'string'
                ? e.find
                : null
        : null
    const now =
      e && typeof e === 'object'
        ? typeof e.new_string === 'string'
          ? e.new_string
          : typeof e.newText === 'string'
            ? e.newText
            : typeof e.new === 'string'
              ? e.new
              : typeof e.replace === 'string'
                ? e.replace
                : null
        : null
    if (was != null || now != null) {
      if (any) out.push({ sign: ' ', s: '⋯', dim: true })
      if (was) push('-', was)
      if (now) push('+', now)
      any = true
    }
  }
  if (!any) {
    const body = pick('content', 'text', 'data', 'body')
    if (body != null) {
      push('+', body, 30)
      any = true
    }
  }
  return any ? out : null
}

/** One line of a command's output, coloured by what it says. */
const outColor = (ln, bad) => {
  if (/^\s*(✔|✓|PASS\b|ok\b)/i.test(ln)) return '#6fd08a'
  if (/^\s*(warn(ing)?\b)/i.test(ln)) return '#e0a43a'
  if (/(^\s*(✗|✖|×|FAIL\b|error\b)|\berror:)/i.test(ln) || bad) return '#f0a9a4'
  return '#a3a19b'
}

/** A plan's program as highlighted lines (each a list of [text, colour]), wrapped to the width, cut after `max` lines. */
function planCode(code, w, max = 60, lim) {
  const per = Math.max(16, Math.floor(w / 7.4))
  const out = []
  for (const ln of String(code || '')
    .replace(/\t/g, '  ')
    .split('\n')) {
    if (out.length >= max) break
    if (ln.length <= per) out.push(codeSegs(ln))
    else
      for (let i = 0; i < ln.length; i += per)
        out.push(codeSegs(`${i ? '    ' : ''}${ln.slice(i, i + per - (i ? 4 : 0))}`))
  }
  const total = String(code || '').split('\n').length
  if (total > 14 && lim) lim.cut.n++
  if (total > max) out.push([[`Show all ${total} lines`, '#7aa7ff']])
  return out
}

/** What a plan answered: ok or the error first, then the value (small JSON or text), the changes it made and what it logged. */
function planResult(raw, bad, run, w, lim) {
  if (run) return { bad: false, head: 'running', lines: [{ t: 'Waiting for the result…', c: '#6f6d68' }] }
  const j = parseJson(raw),
    lines = []
  const push = (txt, c, max0 = 20) => {
    const every = monoLines(txt, w, 100000),
      max = lim?.all ? every.length : max0
    for (const ln of every.slice(0, max)) lines.push({ t: ln, c })
    if (every.length > max0 && lim) lim.cut.n++
    if (every.length > max) lines.push({ t: `… ${every.length - max} more lines`, c: '#6f6d68' })
  }
  if (!j || typeof j !== 'object') {
    push(asText(raw) || 'No output', bad ? '#f0a9a4' : '#a3a19b')
    return { bad, head: bad ? 'failed' : 'result', lines }
  }
  const failed = bad || j.ok === false
  if (j.error) push(String(j.error), '#f4b4af', 8)
  if (j.value !== undefined && j.value !== null) push(asText(j.value), '#e3e1db', 22)
  for (const c of Array.isArray(j.changes) ? j.changes.slice(0, 8) : [])
    push(
      `${c.ok === false ? '✗' : '✓'} ${c.did || ''}${c.error ? ` — ${c.error}` : ''}`,
      c.ok === false ? '#f0a9a4' : '#6fd08a',
      2,
    )
  for (const l of Array.isArray(j.logs) ? j.logs.slice(0, 6) : []) push(String(l), '#8c8a84', 2)
  if (!lines.length) push(failed ? 'The plan failed.' : 'Done. It returned nothing.', failed ? '#f0a9a4' : '#8c8a84')
  return { bad: failed, head: failed ? 'failed' : 'result', lines }
}

/** The tool calls of one reply as one panel. `c` is its top; returns where the next thing starts. `idp` keys the hit areas. */
export function toolPanel(list, X, W, c, idp) {
  const RH = 36,
    iw = W - 52,
    maxMs = Math.max(1, ...list.map((r) => Number(r.durationMs) || 0)),
    anyOpen = st.settings.expandSections !== false, // the setting opens every call, not only a script, command or diff
    rows = list.map((r) => {
      const tv = toolVerb(r),
        okey = `${st.sel}|${idp}${list.indexOf(r)}`,
        open = st.toolOpen[okey] != null ? !!st.toolOpen[okey] : anyOpen, // folded by default; a click opens one, the setting opens them all
        bad = toolFailed(r),
        run = toolRunning(r),
        a = inputOf(r),
        lim = { all: !!st.toolOpen[`${okey}|all`], cut: { n: 0 } }, // all: every line is shown; cut counts what is long enough to be cut
        cmd = tv.kind === 'command' ? String((a && (a.command || a.cmd || a.script)) || '') : ''
      let inLines = [],
        inKv = null,
        outLines = [],
        outKv = null,
        outTxt = ''
      let diff = null,
        term = null,
        plan = null
      if (open && tv.kind === 'plan') {
        const raw = bad ? r.detail || r.error || r.result || 'The call failed.' : run ? '' : r.detail || r.result
        plan = {
          code: planCode(a?.code, iw - 40, lim.all ? 100000 : 14, lim),
          res: planResult(raw, bad, run, iw - 28, lim),
        }
      } else if (open) {
        if (tv.kind === 'edit') diff = diffOf(a, iw - 12, lim)
        if (cmd) inLines = monoLines(`$ ${cmd}`, iw - 12, 14, lim)
        else if (!diff)
          inKv = tv.kind === 'decision' ? { h: -18, rows: [], kw: 0 } : kvLayout(a, iw - 12, 'No input', lim) // a decision's one line is its text: no table of its fields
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
      const codeH = open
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
        moreH = open && lim.cut.n ? 30 : 0, // the Show more / Show less line, when something is long enough to be cut
        bodyH = open ? 6 + codeH + 8 + outH + 12 + imgH + moreH : 0
      return {
        r,
        tv,
        open,
        bad,
        run,
        cmd,
        inLines,
        inKv,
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
  rows.forEach((q, i) => {
    const { r, tv, open, bad, run } = q,
      cy = y + RH / 2,
      id = `${idp}${i}`,
      hv = H_(id)
    // the mark: a spinner while it runs, then a small square, green when it worked and red when it did not
    if (bad) rect(X + 17, cy - 3.5, 7, 7, '#e5534b')
    else if (run)
      text(G.BRL[Math.floor(performance.now() / 80) % G.BRL.length], X + 20, cy, {
        size: 13,
        fam: MONO,
        color: '#e8b84a',
        align: 'c',
      })
    else rect(X + 17, cy - 3.5, 7, 7, '#3fb97a', { opacity: 0.8 })
    const vw = text(tv.verb, X + 38, cy, { size: 13.5, color: '#8c8a84' })
    const dur = run ? '' : fmtDur(r.durationMs || (r.endedAt && r.startedAt ? r.endedAt - r.startedAt : 0)),
      right = X + W - 34 - (dur ? mw(dur, 12) + 64 : 0) - (r.image?.url ? 40 : 0)
    let subj = tv.subj
    while (subj.length > 4 && mw(subj, 13.5, 500, tv.mono ? MONO : undefined) > right - (X + 38 + vw + 10))
      subj = subj.slice(0, -2)
    if (subj !== tv.subj) subj += '…'
    text(subj, X + 38 + vw + 10, cy, {
      size: 13.5,
      weight: 500,
      fam: tv.mono ? MONO : undefined,
      color: bad ? '#f0a9a4' : hv || open ? '#f1efe9' : '#cfcdc7',
    })
    if (dur) {
      // a small bar says how long it took next to the slowest call
      const bw = Math.max(4, Math.round(((Number(r.durationMs) || 0) / maxMs) * 40))
      text(dur, X + W - 34, cy, { size: 12, color: '#8c8a84', align: 'r' })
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
    if (open) {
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
        q.inLines.forEach((ln, k) => text(ln, bx + 14, by + 18 + k * 18, { size: 12.5, fam: MONO, color: '#8fe08a' }))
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
        q.term.lines.forEach((ln, k) =>
          text(ln, bx + 14, ty + k * 18, { size: 12.5, fam: MONO, color: outColor(ln, false) }),
        )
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
        q.inLines.forEach((ln, k) => text(ln, bx + 14, by + 18 + k * 18, { size: 12.5, fam: MONO, color: '#8fe08a' }))
      else {
        let ry = by + 22
        for (const row of q.inKv.rows) {
          if (row.k) text(row.k, bx + 14, ry, { size: 12.5, color: '#8c8a84' })
          row.lines.forEach((ln, k) => {
            text(ln, bx + 14 + q.inKv.kw, ry + k * 18, { size: 13, color: row.dim ? '#8c8a84' : '#e3e1db' })
          })
          ry += row.lines.length * 18 + 6
        }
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
        res.lines.forEach((ln, k) => text(ln.t, bx + 14, oy + 34 + k * 18, { size: 12.5, fam: MONO, color: ln.c }))
      } else if (q.term) {
        /* the terminal box above already shows what it printed */
      } else if (q.outKv) {
        // structured output: its own box, one labelled row per field; an error is tinted, with the reason first and brightest
        rect(bx, oy, bw2, q.outH, bad ? '#241d1c' : '#171716', { r: 4 })
        let ry = oy + 22
        for (const row of q.outKv.rows) {
          const main = row.k === 'error' || row.k === 'message'
          if (row.k) text(row.k, bx + 14, ry, { size: 12.5, color: bad ? '#b98a86' : '#8c8a84' })
          row.lines.forEach((ln, k) => {
            text(ln, bx + 14 + q.outKv.kw, ry + k * 18, {
              size: 13,
              weight: bad && main ? 600 : 400,
              color: bad ? (main ? '#f4b4af' : '#c9a09c') : row.dim ? '#8c8a84' : '#e3e1db',
            })
          })
          ry += row.lines.length * 18 + 6
        }
      } else
        q.outLines.forEach((ln, k) => {
          text(ln, bx + 14, oy + 14 + k * 18, {
            size: 12.5,
            fam: MONO,
            color: bad ? '#f0a9a4' : q.outTxt ? '#a3a19b' : '#6f6d68',
          })
        })
    }
    if (open && q.moreH) {
      const mid = `${id}m`,
        label = q.lim.all ? 'Show less' : 'Show more',
        my = y + q.h - 22
      text(label, X + 26, my, { size: 12.5, weight: 600, color: H_(mid) ? '#a9c7ff' : '#7aa7ff' })
      icon(q.lim.all ? 'chevU' : 'chevD', X + 26 + mw(label, 12.5, 600) + 12, my, 10, '#7aa7ff', 1.6)
      hit(X + 12, my - 12, mw(label, 12.5, 600) + 40, 24, mid, () => {
        st.toolOpen[`${q.okey}|all`] = !q.lim.all
        dirty()
      })
    }
    if (open && q.imgBox)
      drawThumb(r.image, X + 12, y + RH + 2 + 6 + q.codeH + 8 + q.outH + 8, q.imgBox.w, q.imgBox.h, `${id}p`, 12)
    y += q.h
  })
  return c + H + 20
}
