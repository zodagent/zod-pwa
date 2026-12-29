// The "Recent" rows of the sidebar: a chat, the folder it works in (muted, at the right), and an × on hover that takes it off this list (the chat stays where it is).
import { dirty, H_, projectsAll, projOfConv, RUNNING, select, st } from './appState.js'
import { convMenu } from './chatActions.js'
import { mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { loadHidden, pickRecent, saveHidden } from './recentChats.js'
import { DS, MONO } from './renderCore.js'
import { G, V } from './shared.js'

const hidden = loadHidden()

/** The chats to list, newest first, with their folders' names (`cap`: how many; every one when the sidebar pages them itself with Load more). */
export const recentNow = (cap) =>
  pickRecent(V.convs, {
    cap,
    hidden,
    folderOf: (c) => projectsAll().find((p) => p.id === projOfConv(c))?.name || '',
  })

/** One Recent row at `y` (Rr and RWd are the sidebar's width offsets, as in sidebar.js). */
export function drawRecent(r, y, Rr, RWd) {
  const c = r.c,
    sel = c.id === st.sel && st.view === 'chat',
    hov = H_(`rc${c.id}`) || H_(`rx${c.id}`),
    right = 401 + Rr
  hit(8, y - 15, RWd, 31, `rc${c.id}`, () => select(c.id), {
    ctx: () => convMenu(c.id, Math.min(215, V.SBW - 205), y + 14),
  })
  if (RUNNING.has(c.id))
    text(G.brl('helix'), 26, y, { size: 14, fam: MONO, color: '#e8b84a', align: 'c', nb: 1 }) // answering now: the same loader as in its folder
  else icon('chat', 26, y, 16, sel ? DS.accent : hov ? '#cfcdc7' : '#8c8a84', 1.5)
  const folder = r.folder,
    tail = hov ? 30 : folder ? Math.min(110, mw(folder, 12)) + 16 : 0 // what sits at the right: the folder's name, or the × when pointed at
  let title = c.title
  while (title.length > 3 && mw(title, 14.5) > right - 44 - tail - 8) title = title.slice(0, -1)
  if (title !== c.title) title = `${title.trimEnd()}…`
  text(title, 44, y, { color: sel ? DS.accent : hov ? '#ffffff' : '#bdbbb5', weight: sel ? 600 : 400, raw: 1 })
  if (hov) {
    const hx = H_(`rx${c.id}`)
    icon('x', right, y, 13, hx ? '#ffffff' : '#a3a19b', 1.6)
    hit(
      right - 14,
      y - 12,
      28,
      24,
      `rx${c.id}`,
      () => {
        hidden.add(c.id)
        saveHidden(hidden)
        dirty()
      },
      { tip: 'Remove from Recent' },
    )
  } else if (folder) {
    let f = folder
    while (f.length > 3 && mw(f, 12) > 100) f = f.slice(0, -1)
    text(f === folder ? f : `${f.trimEnd()}…`, right, y + 1, { size: 12, color: '#7d7b75', align: 'r', raw: 1 })
  }
}
