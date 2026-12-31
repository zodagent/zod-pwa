// The lists above the message box: the / commands and the @ mentions (the pickers of model and folder come from pickEngine.js and use the same drawing).
// This file builds the rows and keeps the highlight; suggestModel.js has the pure parts, suggestDraw.js draws.
import { dirty, st } from './appState.js'
import { relaysOn, relayWord } from './daemonNeeded.js'
import { DATA } from './hitRegions.js'
import { mentionItems } from './mentions.js'
import { pageList } from './pageWidgets.js'
import { pickRows } from './pickEngine.js'
import { G, V } from './shared.js'
import { fileParts, nextSel, SG_CAP, SG_ROWS, windowOff } from './suggestModel.js'

/** The routines that are on: their commands join the slash list. */
export const routinesOn = () => {
  const m = G.CX?.folders
  return m && !m.safe ? (m.routines || []).filter((x) => x.on) : []
}

/** every slash command: Zod's own and the ones the routines that are on answer */
export const slashAll = () =>
  DATA.slash
    .filter(([c]) => (relaysOn() ? c !== '/routines' && c !== '/connectors' : c !== '/relays'))
    .concat(
      routinesOn()
        .filter((k) => k.approved && !k.broken)
        .flatMap((k) => k.commands.map((c) => [`/${c}`, k.title])),
    )

/** What was typed after the / or @ that opens the list. */
export const typedQuery = () => /[/@]([^\s@/]*)$/.exec(st.input)?.[1] || ''

/** Everything the @ can point at: the places, your chats, routines, connectors and folders. */
const pointable = () => [
  ...[
    'Settings',
    'Wallpaper',
    'Keyboard shortcuts',
    'Notifications',
    ...pageList().map((p) => p[0]),
    'Usage',
    'Context',
    'Updates',
  ].map((t) => [t, 'place']),
  ...(st.routines || []).map((r) => [r.title, relayWord('relay', 'routine')]),
  ...(G.CX?.servers || []).map((s) => [s.name || s.id, relayWord('app', 'connector')]),
  ...(st.projects || []).map((p) => [p.name, 'folder']),
  ...V.convs.filter((c) => !c.fresh && !c.panelKind).map((c) => [c.title, 'chat']),
]

/** All the rows of the open / or @ list (not only the ones in view), best first. */
function allRows(v) {
  if (v[0] === '/' && !/\s/.test(v))
    return slashAll()
      .filter((i) => i[0].startsWith(v.toLowerCase()))
      .map((i) => ({ k: 'cmd', a: i[0], b: i[1], ins: `${i[0]} ` }))
  const m = /(^|\s)@([^\s@]*)$/.exec(v)
  if (!m) return []
  const q = m[2].toLowerCase(),
    head = v.slice(0, v.length - m[2].length - 1),
    ment = (full, kind, hint = '') => {
      // a file shows its name and, quietly, where it is; everything else its name and what it is for
      const f = kind === 'file' ? fileParts(full) : null
      return {
        k: 'ment',
        a: `@${full}`,
        name: `@${f ? f.name : full}`,
        hint: f ? f.dir : hint,
        kind,
        ins: `${head}@[${full}] `,
      }
    }
  return [
    ...mentionItems(q).map((i) => ment(i.name, i.kind, i.kind === 'file' ? '' : i.hint)), // skills, agents, files (fuzzy)
    ...pointable()
      .filter(([t]) => t?.toLowerCase().includes(q))
      .map(([t, kind]) => ment(t, kind)),
  ].slice(0, SG_CAP)
}

/** The rows in view (a window of the whole list), each with `abs` (its place in the whole list) and `hot` (the one Enter takes). */
export function composerSugg() {
  if (st.pick) return pickRows()
  const v = st.input
  if (st.sgq !== v) Object.assign(st, { sgq: v, sgi: 0, sgoff: 0 }) // typing sends the highlight back to the first
  if (!v || st.sgDismiss === v) return []
  const all = allRows(v),
    n = all.length
  st.sgn = n
  st.sgi = Math.min(Math.max(0, st.sgi || 0), Math.max(0, n - 1))
  st.sgoff = windowOff(st.sgoff || 0, st.sgi, n)
  return all
    .slice(st.sgoff, st.sgoff + SG_ROWS)
    .map((r, i) => ({ ...r, abs: st.sgoff + i, hot: st.sgoff + i === st.sgi }))
}

/** The key moved the highlight of the open list (the arrows, PageUp, PageDown). */
export function sgKey(key) {
  st.sgi = nextSel(st.sgi || 0, key, st.sgn || 0)
  dirty()
}

/** One step with the wheel, or the pointer moving onto a row: no wrap, just the next row or the one pointed at. */
export function sgSet(abs) {
  if (st.pick) st.pick.sel = abs
  else st.sgi = abs
}
export function sgWheel(dy) {
  const by = dy > 0 ? 1 : -1
  if (st.pick) st.pick.sel = Math.min(Math.max(0, st.pick.sel + by), Math.max(0, (st.pick.n || 1) - 1))
  else st.sgi = Math.min(Math.max(0, (st.sgi || 0) + by), Math.max(0, (st.sgn || 1) - 1))
  dirty()
  return true
}
