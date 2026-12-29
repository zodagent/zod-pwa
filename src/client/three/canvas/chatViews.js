// The places of the app as Zod answers them in the chat: what is going on (notifications, routines, connectors, context, usage, shortcuts), each as
// short questions with the things you can do under them as pills. Every press is reported by Zod in the next message. Nothing here is a panel.

import { updateView } from '../zodLiveMap.js'
import { dirty, select, st } from './appState.js'
import { LIVE, liveRt } from './chatActions.js'
import { plain } from './chatAsk.js'
import { context } from './chatContext.js'
import { headline, hintLine, listLines } from './chatMin.js'
import { clip, note, start } from './chatSay.js'
import { extensionHint, installHint } from './daemonNeeded.js'
import { text } from './drawPrimitives.js'
import { inlineField } from './inlineField.js'
import { CX } from './mainLayout.js'
import { chipOf, groupNotes } from './noteGroups.js'
import { ago } from './pageWidgets.js'
import { MONO } from './renderCore.js'
import { noteOpen, runRoutine } from './routinesPage.js'
import { G, V } from './shared.js'
import { SHORTCUTS } from './shortcuts.js'
import { UPD, updateAct } from './sidebarRows.js'

/* ---------- notifications ---------- */
function notifications(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const all = st.notes || [],
      unread = all.filter((n) => n.unread).length,
      waiting = all.filter((n) => n.approval).length,
      flt = st.noteFilter || 'all',
      notes = all.filter((n) =>
        flt === 'unread' ? n.unread : flt === 'problems' ? n.level === 'bad' || n.level === 'warn' : true,
      ),
      per = 8 * (st.notePages || 1),
      // the same notification again and again is one row with a count; every number on this card counts rows as shown, and the chip says how many each stands for
      rows = groupNotes(notes),
      unreadRows = groupNotes(all.filter((n) => n.unread)).length
    if (!all.length) {
      const yy = y + headline(x, y, w, 'Nothing needs you', '#3fb97a')
      return (
        yy +
        hintLine(
          x,
          yy,
          w,
          [{ label: 'Failed and finished routines, and questions for you, show up here.', dim: true }],
          'nt',
        ) -
        y
      )
    }
    let yy =
      y +
      headline(
        x,
        y,
        w,
        waiting ? `${waiting} waiting for you` : unread ? `${unreadRows} unread` : `${rows.length} notifications`,
        waiting ? '#d99a1f' : unread ? '#e8b84a' : '#55534e',
      )
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: 'Show:', dim: true },
        ...[
          ['all', `All (${groupNotes(all).length})`],
          ['unread', `Unread (${unreadRows})`],
          ['problems', 'Problems'],
        ].map(([k, label]) => ({
          label,
          on: flt === k,
          fn: () => {
            st.noteFilter = k
            st.notePages = 1
            dirty()
          },
        })),
        ...(unread
          ? [
              {
                label: 'Mark all read',
                fn: () => {
                  notes.forEach((n) => {
                    n.unread = false
                  })
                  LIVE?.noteOp('readAll').catch(() => {})
                  note('success', `I marked all ${unread} notifications as read.`)
                },
              },
            ]
          : []),
      ],
      'nti',
    )
    yy += listLines(
      x,
      yy,
      w,
      '',
      rows.slice(0, per).map((g) => {
        const n = g.n, // the newest of the row; Dismiss and Mark read are for all it stands for
          each = (op) => Promise.all(g.members.map((m) => LIVE?.noteOp(op, { id: m.id }))).catch(() => {})
        const gone = (said) => {
          st.notes = st.notes.filter((z) => !g.members.includes(z))
          note(said.kind, said.text)
        }
        return {
          mark: '●',
          markColor:
            n.level === 'bad'
              ? '#e5534b'
              : n.level === 'warn' || n.approval
                ? '#d99a1f'
                : g.unread
                  ? '#e8b84a'
                  : '#55534e',
          text: clip(n.title, 60),
          chip: chipOf(g),
          sub: ago(n.t),
          actions: n.approval
            ? [
                {
                  label: 'Allow',
                  on: true,
                  fn: () => {
                    LIVE?.answer(n.approval, true, '').catch(() =>
                      note('danger', `I could not pass your answer on for: ${n.title}.`),
                    )
                    gone({ kind: 'success', text: `I allowed it: ${n.title}. I am carrying on with it.` })
                  },
                },
                {
                  label: 'Deny',
                  fn: () => {
                    LIVE?.answer(n.approval, false, '').catch(() => {})
                    gone({ kind: 'info', text: `I denied it: ${n.title}. I will not do that.` })
                  },
                },
              ]
            : [
                {
                  label: 'Open',
                  fn: () => noteOpen(n),
                },
                ...(g.unread
                  ? [
                      {
                        label: 'Mark read',
                        fn: () => {
                          g.members.forEach((m) => {
                            m.unread = false
                          })
                          each('read')
                          dirty()
                        },
                      },
                    ]
                  : []),
                {
                  label: 'Dismiss',
                  fn: () => {
                    each('dismiss')
                    st.notes = st.notes.filter((z) => !g.members.includes(z))
                    dirty()
                  },
                },
              ],
        }
      }),
      'nt',
    )
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: rows.length ? `${Math.min(per, rows.length)} of ${rows.length}` : 'None here', dim: true },
        ...(rows.length > per
          ? [
              {
                label: 'Show 8 more',
                on: true,
                fn: () => {
                  st.notePages = (st.notePages || 1) + 1
                  dirty()
                },
              },
            ]
          : []),
        ...(all.length
          ? [
              {
                label: 'Clear all',
                fn: () => {
                  st.notes = []
                  LIVE?.noteOp('clear').catch(() => {})
                  dirty()
                },
              },
            ]
          : []),
      ],
      'ntm',
    )
    return yy - y
  })
}

/* ---------- routines ---------- */
function routines(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const list = st.routines || [],
      failing = list.filter((r) => r.status === 'error').length,
      on = list.filter((r) => r.on).length
    let yy =
      y +
      headline(
        x,
        y,
        w,
        list.length ? `${on} of ${list.length} routines on${failing ? `, ${failing} failing` : ''}` : 'No routines yet',
        failing ? '#e5534b' : on ? '#3fb97a' : '#55534e',
      )
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: 'A routine is something I do on my own, on a timetable or when you ask.', dim: true },
        ...installHint('Routines that run while this page is closed'),
        ...extensionHint('A routine that uses your browser'),
        {
          label: 'New routine',
          on: true,
          fn: () =>
            start(
              'Make a routine that ',
              'Finish the sentence in the message box and send it: I will make the routine and say when it is ready.',
            ),
        },
      ],
      'rtn',
    )
    yy += 4
    if (list.length)
      yy += listLines(
        x,
        yy,
        w,
        '',
        list.slice(0, 10).map((r) => {
          const when = r.nextRunAt
            ? `next ${ago(r.nextRunAt).replace(' ago', '')}`
            : r.mode === 'manual'
              ? 'when you ask'
              : r.mode
          return {
            mark: '●',
            markColor:
              r.status === 'error' ? '#e5534b' : r.status === 'running' ? '#4f86e8' : r.on ? '#3fb97a' : '#55534e',
            text: r.title,
            dim: !r.on,
            sub: r.status === 'error' ? `failed: ${clip(r.lastResult, 30)}` : `${r.on ? '' : 'off · '}${when}`,
            subColor: r.status === 'error' ? '#e5534b' : undefined,
            actions: [
              {
                label: 'Run',
                fn: () => {
                  runRoutine(r)
                  note('info', `I started “${r.title}”. I will say how it went.`)
                },
              },
              {
                label: r.on ? 'Off' : 'On',
                fn: () => {
                  liveRt('toggle', r)
                  note('success', `“${r.title}” is now ${r.on ? 'off' : 'on'}.`)
                },
              },
              ...(r.builtin
                ? []
                : [
                    {
                      label: 'Delete',
                      danger: true,
                      fn: () => {
                        liveRt('remove', r)
                        note('success', `I deleted “${r.title}”.`)
                      },
                    },
                  ]),
            ],
          }
        }),
        'rt',
      )
    return yy - y
  })
}

/* ---------- shortcuts ---------- */
function shortcuts(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const mine = st.shortcuts || []
    let yy =
      y +
      headline(
        x,
        y,
        w,
        mine.length ? `${mine.length} shortcuts of your own` : 'No shortcuts of your own yet',
        mine.length ? '#3fb97a' : '#55534e',
      )
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: 'A shortcut runs a routine, opens a page or starts a chat from the keys you choose.', dim: true },
        {
          label: 'Add a shortcut',
          on: true,
          fn: () => {
            G.askForShortcut?.()
            note(
              'info',
              'I put a starter sentence in the message box. Add the keys and what they should do, send it, and I will set it up and confirm here.',
            )
          },
        },
      ],
      'scn',
    )
    if (mine.length)
      yy += listLines(
        x,
        yy,
        w,
        'YOURS',
        mine.map((s) => ({
          text: s.label,
          sub: s.keys,
          actions: [
            {
              label: 'Run',
              fn: () => {
                note('info', `Running your shortcut ${s.label}.`)
                G.runShortcut?.(s)
              },
            },
            {
              label: 'Remove',
              danger: true,
              fn: () => {
                G.removeShortcut?.(s.id)
                note('success', `I removed your shortcut ${s.label} (${s.keys}).`)
              },
            },
          ],
        })),
        'sc',
      )
    text('BUILT IN', x, yy + 8, { size: 10.5, weight: 700, color: '#7d7b75', nb: 1 })
    yy += 28
    const half = Math.ceil(SHORTCUTS.length / 2),
      cw = Math.floor((w - 24) / 2)
    SHORTCUTS.forEach(([keys, what], i) => {
      const cx = x + (i < half ? 0 : cw + 24),
        cy = yy + (i % half) * 24
      text(what, cx, cy + 8, { size: 12.5, color: '#bdbbb5', nb: 1 })
      text(keys, cx + cw, cy + 8, { size: 11.5, color: '#8c8a84', fam: MONO, align: 'r', nb: 1 })
    })
    return yy + half * 24 - y
  })
}

/* ---------- updates ---------- */
function updates(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const v = updateView(UPD.s),
      busy = v.kind === 'busy',
      title =
        {
          ok: 'Zod is up to date',
          update: 'A newer Zod is ready',
          restart: 'Restart to finish updating',
          error: 'I could not check',
          busy: 'Checking…',
        }[v.kind] || v.label,
      act = v.kind === 'update' ? 'Install and restart' : v.kind === 'restart' ? 'Restart now' : 'Check again',
      hint = `${v.sub ? `${v.sub}. ` : ''}${v.kind === 'ok' ? 'I check on my own now and then, and install without losing your chats or settings.' : v.kind === 'update' || v.kind === 'restart' ? 'Installing keeps your chats and settings. I will say when it is done.' : v.kind === 'error' ? 'Check your connection and try again.' : ''}`
    if (busy) dirty()
    let yy = y + headline(x, y, w, title, v.kind === 'ok' ? '#3fb97a' : v.kind === 'error' ? '#e5534b' : '#e8b84a')
    if (v.label !== title) yy += hintLine(x, yy, w, [{ label: v.label, dim: true }], 'upl')
    if (hint) yy += hintLine(x, yy, w, [{ label: hint, dim: true }], 'uph')
    if (!busy)
      yy += hintLine(
        x,
        yy,
        w,
        [
          {
            label: act,
            on: v.kind !== 'ok',
            fn: () => {
              note('info', v.kind === 'ok' || v.kind === 'error' ? 'Checking for updates…' : 'Updating Zod…')
              updateAct()
            },
          },
        ],
        'up',
      )
    return yy - y
  })
}

/* ---------- search ---------- */
function search(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const q = (st.searchQ || '').trim().toLowerCase(),
      chats = V.convs.filter((v) => !v.fresh && !v.parent && !v.panelKind),
      snippet = (v) => {
        const l = st.msgs[v.id] || [],
          hit = q ? l.find((m) => String(m.t).toLowerCase().includes(q)) : l.at(-1)
        if (!hit) return ''
        const t = String(hit.t).replace(/\s+/g, ' '),
          i = q ? Math.max(0, t.toLowerCase().indexOf(q) - 30) : 0
        return clip(t.slice(i), 100)
      },
      found = chats.filter(
        (v) =>
          !q ||
          v.title.toLowerCase().includes(q) ||
          (st.msgs[v.id] || []).some((m) => String(m.t).toLowerCase().includes(q)),
      )
    let yy =
      y +
      headline(
        x,
        y,
        w,
        q
          ? `${found.length} chat${found.length === 1 ? '' : 's'} with “${st.searchQ}”`
          : `${chats.length} chat${chats.length === 1 ? '' : 's'}`,
        q ? '#e8b84a' : '#55534e',
      )
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: 'Search the titles and the words in your chats.', dim: true },
        ...(q
          ? [
              {
                label: 'Show every chat',
                fn: () => {
                  st.searchQ = ''
                  dirty()
                },
              },
            ]
          : []),
      ],
      'sq',
    )
    // the chats filter as you type, on this line
    yy += inlineField(x, yy, w, st, 'searchQ', 'sqf', { placeholder: 'Type to search your chats' })
    yy += listLines(
      x,
      yy,
      w,
      '',
      found.slice(0, 10).map((v) => ({
        text: v.title,
        sub: clip(snippet(v) || 'No messages yet', 34),
        action: {
          label: 'Open',
          fn: () => {
            note('info', `Opening “${v.title}”.`)
            select(v.id)
          },
        },
      })),
      'sr',
    )
    if (found.length > 10)
      yy += hintLine(
        x,
        yy,
        w,
        [{ label: `and ${found.length - 10} more: add a word to narrow it down.`, dim: true }],
        'srm',
      )
    return yy - y
  })
}

/* ---------- everything: the places ---------- */
function home(_b, X, c, width) {
  const go = (label, kind, only) => ({
    text: label,
    action: { label: 'Open', fn: () => G.answer({ label, run: () => G.chatPanel(kind, only) }) },
  })
  const list = [
    { sub: 'Look, wallpaper, model, safety', ...go('Settings', 'settings') },
    { sub: 'Pick a picture', ...go('Wallpaper', 'wallpaper') },
    { sub: `${(st.notes || []).length} waiting`, ...go('Notifications', 'notifications') },
    { sub: `${(st.routines || []).length} that run on their own`, ...go('Routines', 'routines') },
    { sub: `${(CX.servers || []).length} apps connected`, ...go('Connectors', 'connectors') },
    { sub: 'Keys for the things you do', ...go('Keyboard shortcuts', 'shortcuts') },
    { sub: 'How full this chat is', ...go('Context', 'context') },
    { sub: 'Your messages, by day', ...go('Usage', 'usage') },
    { sub: 'Is there a newer Zod?', ...go('Updates', 'update') },
    { sub: 'The daemon and Chrome', ...go('Computer and Chrome', 'daemon') },
    { sub: 'Find a chat', ...go('Search', 'search') },
  ]
  return plain(X, c, width, (x, y, w) => {
    const yy = y + headline(x, y, w, 'Where to?', '#e8b84a')
    return yy + listLines(x, yy, w, '', list, 'hm') - y
  })
}

G.viewBlocks = {
  'zod-notifications': notifications,
  'zod-routines': routines,
  'zod-shortcuts': shortcuts,
  'zod-context': context,
  'zod-home': home,
  'zod-update': updates,
  'zod-search': search,
}

/** Short messages that mean "take me there": they open the place in the chat, so the whole app can be driven by typing (anything longer goes to Zod). */
/** @type {[RegExp, string][]} */
const WHERE = [
  [/^(settings?|preferences|options)$/, 'settings'],
  [/^wall ?papers?$/, 'wallpaper'],
  [/^(keyboard )?shortcuts?$/, 'shortcuts'],
  [/^notifications?$/, 'notifications'],
  [/^routines?$/, 'routines'],
  [/^connectors?$/, 'connectors'],
  [/^usage$/, 'usage'],
  [/^context$/, 'context'],
  [/^updates?$/, 'update'],
  [/^(daemon|computer|chrome|extension|connection)$/, 'daemon'],
  [/^search$/, 'search'],
  [/^(menu|home|help|everything|what can i do)$/, 'home'],
]
G.route = (t) => {
  const w = t
    .trim()
    .toLowerCase()
    .replace(/[?.!]+$/, '')
    .replace(/^(please )?(open|show|go to|take me to|show me)( my| the)?\s+/, '')
    .replace(/^@\[(.*)\]$/, '$1')
  if (t.split(/\s+/).length > 6) return false
  const hit = WHERE.find(([re]) => re.test(w))
  if (!hit) return false
  st.input = ''
  G.chatPanel(hit[1], undefined, t.trim()) // what was typed is what shows as the person's message
  return true
}
