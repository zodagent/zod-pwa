// The context of a chat in the chat: how full the model's memory is, what fills it, and everything around it with the controls the old panel had.

import { contextParts } from '../zodLive.js'
import { kTokens } from '../zodLiveMap.js'
import { conv, H_, msgsOf, st } from './appState.js'
import { COMPACT_AT, compactChoice, compactNow, setCompactChoice } from './autoCompact.js'
import { LIVE, liveMode } from './chatActions.js'
import { plain } from './chatAsk.js'
import { hintLine, listLines } from './chatMin.js'
import { note, start } from './chatSay.js'
import { folderLabel } from './composerPicks.js'
import { mw, rect, text } from './drawPrimitives.js'
import { openFolderPicker } from './folderInline.js'
import { hit, shortModel } from './hitRegions.js'
import { CX, WS } from './mainLayout.js'
import { writerName } from './modelList.js'
import { queueClear, queueOf } from './queue.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'

const BAR = ['#3d7de0', '#f97316', '#14b8a6', '#f59e0b', '#8c8a84']
// what each part of the memory is, said when it is pressed
const WHAT = {
  Messages: 'what you and I have said in this chat. A long chat is summarised when it fills up.',
  'Tool results': 'what the steps I ran returned (files read, command output). Long ones are cut short.',
  'Connector tools':
    'the list of what each connected app lets me do, sent with every message. Fewer connectors on means more room.',
  'System tools': 'the list of my own tools, sent with every message.',
  'System prompt': 'my standing instructions and the routines that are on.',
}
const pctColor = (p) => (p >= 85 ? '#e5534b' : p >= 60 ? '#e8b84a' : '#3fb97a')

/* ---------- the context: quiet, like the theme panel: a line, the stripes, and plain words ---------- */
export function context(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const msgs = msgsOf(st.sel).filter((m) => !m.local),
      servers = (CX.servers || []).filter((v) => v.status === 'connected'),
      base = contextParts(msgs, servers, CX.win, conv(st.sel)?.ctx || 0),
      info = WS.info || {},
      todos = WS.todos?.[st.sel] || [],
      routinesOn = CX.folders?.routines || [],
      bg = (CX.term?.processes || []).filter((p) => p.chat === st.sel),
      queued = queueOf(st),
      choice = compactChoice(),
      over = base.used > base.win, // more was sent than the window I assumed: the window is not known for this model
      calls = msgs.reduce((n, m) => n + (m.tools?.length || 0), 0),
      S = st.settings,
      rows = base.rows
    // the line: how full the memory is, big, in the typewriter face, over a line in the colour of how full
    text(over ? `${kTokens(base.used)} tokens in memory` : `${base.pct}% of the model's memory`, x + 4, y + 18, {
      size: 22,
      weight: 500,
      fam: MONO,
      color: '#f1efe9',
      nb: 1,
    })
    rect(x, y + 36, w, 2, over ? '#e8b84a' : pctColor(base.pct), { opacity: 0.9 })
    // the stripes: each part as wide as its tokens, the free room last; press a stripe to hear what it is
    const share = over ? base.used : base.win, // a share is of the window, or of what was sent when that is more
      free = Math.max(0, base.win - base.used),
      parts = [
        ...rows.map((r, i) => ({ name: r.name, tokens: r.tokens, color: BAR[i] })),
        { name: 'Free', tokens: free, color: '#2a2a28' },
      ],
      total = parts.reduce((a, r) => a + r.tokens, 0) || 1
    let sx = x
    parts.forEach((r, i) => {
      const bw =
          i === parts.length - 1 ? x + w - sx : r.tokens > 0 ? Math.max(3, Math.round((r.tokens / total) * w)) : 0,
        id = `cxs${i}`
      if (bw > 0) {
        rect(sx, y + 50, bw, 40, r.color)
        if (r.name !== 'Free')
          hit(sx, y + 50, bw, 40, id, () =>
            note(
              'info',
              `${r.name} takes ${kTokens(r.tokens)} tokens (${Math.round((100 * r.tokens) / Math.max(1, share))}% of the memory): ${WHAT[r.name] || 'part of what I carry.'}`,
            ),
          )
      }
      sx += bw
    })
    // the colour map: every colour once, with its name, its tokens and its share; press one to hear what it is
    let kx = x,
      ky = y + 104
    parts.forEach((r, i) => {
      const label = `${r.name}  ${kTokens(r.tokens)} · ${Math.round((100 * r.tokens) / Math.max(1, share))}%`,
        lw = mw(label, 11.5, 500) + 22,
        id = `cxk${i}`
      if (kx + lw > x + w && kx > x) {
        kx = x
        ky += 20
      }
      rect(kx, ky + 1, 10, 10, r.color)
      text(label, kx + 16, ky + 7, { size: 11.5, weight: 500, color: H_(id) ? '#ffffff' : '#a9a7a1', nb: 1 })
      if (r.name !== 'Free')
        hit(kx, ky - 3, lw, 20, id, () => note('info', `${r.name}: ${WHAT[r.name] || 'part of what I carry.'}`))
      kx += lw + 8
    })
    let yy = ky + 28
    // what it is, in plain words
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label: over
            ? `${kTokens(base.used)} tokens sent; I do not know this model's window (${kTokens(base.win)} assumed)`
            : `${kTokens(base.used)} of ${kTokens(base.win)} tokens used`,
        },
        { label: `${msgs.length} messages` },
        { label: `${calls} tool calls` },
        ...(bg.some((p) => p.running)
          ? [{ label: `${bg.filter((p) => p.running).length} running now`, color: '#3fb97a' }]
          : []),
      ].map((it) => ({ ...it, dim: true })),
      'cxi',
    )
    // what can be done, as hints
    const decide = S.decisionModel || S.decisionBaseUrl ? S.decisionModel || 'its default model' : ''
    yy += 4
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label: CX.busy ? 'Compacting…' : 'Compact now',
          fn: () => {
            note('info', 'Compacting this chat…')
            compactNow()
          },
        },
        ...Object.keys(COMPACT_AT).map((k) => ({
          label: `${k === 'Off' ? 'No auto-compact' : `Auto-compact ${k === 'Auto' ? '' : `${k.toLowerCase()} `}${Math.round(COMPACT_AT[k] * 100)}%`}`,
          on: k === choice,
          fn: () => {
            setCompactChoice(k)
            note('success', `Auto-compact is now ${k}.`)
          },
        })),
      ],
      'cxc',
    )
    yy += hintLine(
      x,
      yy,
      w,
      [
        ...['Ask', 'Auto'].map((m) => ({
          label: m === 'Ask' ? 'Ask first' : 'Run on its own',
          on: st.mode === m,
          fn: () => {
            liveMode(m)
            note('success', m === 'Ask' ? 'I will ask before I change anything.' : 'I will go ahead without asking.')
          },
        })),
        {
          label: `Folder: ${info.folder || S.workFolder ? info.name || folderLabel() : 'none'}${info.branch ? ` (${info.branch})` : ''}`,
          fn: () => {
            note('info', 'The folder list is open. Pick the folder I should work in.')
            openFolderPicker()
          },
        },
        {
          label: `Writes: ${LIVE && !st.linked ? 'no model linked' : shortModel(writerName() || st.model)}`,
          color: LIVE && !st.linked ? '#e5534b' : undefined,
          fn: () => G.chatPanel('settings', 'provider'),
        },
        { label: `Decides: ${decide || 'the model above'}`, fn: () => G.chatPanel('settings', 'provider') },
        ...(info.branch && (info.added || info.removed || info.files)
          ? [
              {
                label: `+${info.added || 0} −${info.removed || 0}: create a pull request`,
                fn: () =>
                  start(
                    `Create a pull request for the changes on ${info.branch}: review the diff, commit it with a clear message, push the branch and open the PR.`,
                    'Send it and I will do it step by step, saying each one.',
                  ),
              },
            ]
          : []),
      ],
      'cxa',
    )
    yy += 6
    // the rest, as short quiet lists
    const done = (t) => t.status === 'done' || t.status === 'completed'
    if (todos.length)
      yy += listLines(
        x,
        yy,
        w,
        `TO-DO · ${todos.filter(done).length} OF ${todos.length} DONE`,
        todos.slice(0, 8).map((t) => ({
          mark: done(t) ? '✓' : '○',
          markColor: done(t) ? '#3fb97a' : '#e8b84a',
          text: t.content || t.text || t.title || '',
          dim: done(t),
        })),
        'cxt',
      )
    if (bg.length)
      yy += listLines(
        x,
        yy,
        w,
        `BACKGROUND TASKS · ${bg.filter((p) => p.running).length} RUNNING`,
        bg.slice(0, 6).map((p) => ({
          mark: '●',
          markColor: p.running ? '#3fb97a' : '#55534e',
          text: (p.name && p.name !== 'run' ? p.name : p.command) || 'task',
          sub: p.running ? '' : p.code ? `exit ${p.code}` : 'finished',
          action: p.running
            ? {
                label: 'Stop',
                danger: true,
                fn: async () => {
                  try {
                    await LIVE.terminalStop(p.id)
                    CX.term = await LIVE.terminal()
                    note('success', 'I stopped it.')
                  } catch (_e) {
                    note('danger', 'I could not stop it.')
                  }
                },
              }
            : undefined,
        })),
        'cxb',
      )
    if (queued.length)
      yy += listLines(
        x,
        yy,
        w,
        `WAITING MESSAGES · ${queued.length}`,
        [
          ...queued.slice(0, 4).map((m) => ({ mark: '·', text: typeof m === 'object' ? m.t : m })),
          {
            mark: ' ',
            text: 'Clear them',
            action: {
              label: 'Clear',
              danger: true,
              fn: () => {
                queueClear(st)
                note('success', 'I cleared the waiting messages.')
              },
            },
          },
        ],
        'cxq',
      )
    yy += listLines(
      x,
      yy,
      w,
      `CONNECTORS · ${servers.length} ON, ${servers.reduce((n, v) => n + (v.tools || []).length, 0)} TOOLS`,
      servers.length
        ? servers.slice(0, 6).map((v, i) => ({
            mark: '●',
            markColor: '#3fb97a',
            text: v.name || v.id,
            sub: `${(v.tools || []).length} tools`,
            action: i === 0 ? { label: 'Manage', fn: () => G.chatPanel('connectors') } : undefined,
          }))
        : [{ mark: '○', text: 'None connected', action: { label: 'Add one', fn: () => G.chatPanel('connectors') } }],
      'cxn',
    )
    if (routinesOn.length)
      yy += listLines(
        x,
        yy,
        w,
        `BEHAVIOUR ROUTINES · ${routinesOn.filter((k) => k.on).length} ON`,
        routinesOn.slice(0, 8).map((k) => ({
          mark: '●',
          markColor: k.on ? '#3fb97a' : '#55534e',
          text: k.title || k.name,
          sub: k.broken ? 'stopped' : k.code ? 'runs code' : '',
          action: {
            label: k.on ? 'Turn off' : 'Turn on',
            fn: async () => {
              if (!k.on && k.code && !k.approved)
                return note(
                  'info',
                  `“${k.title || k.name}” runs code. Say “allow ${k.name}” and I will show you what it does first.`,
                )
              try {
                const j = await LIVE.folderOp('switch', k.name, { on: !k.on })
                if (j?.ok) CX.folders = j
                note(
                  j?.ok ? 'success' : 'danger',
                  j?.ok ? `“${k.title || k.name}” is now ${k.on ? 'off' : 'on'}.` : j?.error || 'That did not work.',
                )
              } catch (_e) {
                note('danger', 'I could not reach my server.')
              }
            },
          },
        })),
        'cxr',
      )
    return yy - y + 4
  })
}
