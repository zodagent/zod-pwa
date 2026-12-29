// The notifications card's rows, from its groups (noteGroups.js): a group of more than one notification is a row with its folder, a chevron and a count, that opens in
// place to its members; each row has its own Dismiss / Mark read / Open (a group's act on every member).
import { conv, dirty, projectsAll, projOfConv, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { clip, note } from './chatSay.js'
import { chipOf, opens } from './noteGroups.js'
import { ago } from './pageWidgets.js'
import { noteOpen } from './routinesPage.js'

/** The name of the folder a chat works in ('' for none), and the chat's own title: what groups a chat's notifications. */
export const noteLooks = {
  folderOf: (session) => {
    const c = conv(session)
    return (c && projectsAll().find((p) => p.id === projOfConv(c))?.name) || ''
  },
  titleOf: (session) => conv(session)?.title || '',
}

const MARK = (n, unread) =>
  n.level === 'bad' ? '#e5534b' : n.level === 'warn' || n.approval ? '#d99a1f' : unread ? '#e8b84a' : '#55534e'

/** One row for a group (or for one member shown on its own): its words, and what its buttons do to every notification it stands for. */
function lineOf(g, extra = {}) {
  const n = g.n, // the newest; Dismiss and Mark read are for all it stands for
    each = (op) => Promise.all(g.members.map((m) => LIVE?.noteOp(op, { id: m.id }))).catch(() => {})
  const gone = (said) => {
    st.notes = st.notes.filter((z) => !g.members.includes(z))
    note(said.kind, said.text)
  }
  const line = {
    mark: '●',
    markColor: MARK(n, g.unread),
    text: clip(g.title, 60),
    chip: chipOf(g),
    sub: ago(n.t),
    ...extra,
  }
  if (n.approval)
    return {
      ...line,
      actions: [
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
      ],
    }
  return {
    ...line,
    actions: [
      { label: 'Open', fn: () => noteOpen(n) },
      ...(g.unread
        ? [
            {
              label: 'Mark read',
              fn: () => {
                for (const m of g.members) m.unread = false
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
}

/** The lines of the card for these groups: a group that holds several shows its folder and a chevron, and (when opened) its members under it, newest first. */
export function noteRows(groups) {
  const out = []
  for (const g of groups) {
    if (!opens(g)) {
      out.push(lineOf(g))
      continue
    }
    const open = !!st.noteOpenG?.[g.key]
    out.push(
      lineOf(g, {
        tag: g.folder,
        fold: {
          open,
          fn: () => {
            st.noteOpenG = { ...st.noteOpenG, [g.key]: !open }
            dirty()
          },
        },
      }),
    )
    if (open)
      for (const m of g.members)
        out.push(lineOf({ n: m, members: [m], count: m.count || 1, unread: m.unread, title: m.title }, { indent: 18 }))
  }
  return out
}
