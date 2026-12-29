// The model of the lists above the message box (the / commands, the @ mentions, and the pickers of model and folder): which rows show, how a key moves
// the highlight, how a row is split into its parts, and how wide each part may be. Pure (no drawing), so it can be tested.

export const SG_ROWS = 8 // rows in view at once; a longer list scrolls
export const SG_CAP = 40 // the most rows one list holds

/** The room the list takes above the box: the rows, a little air, and the one-line key hint at the foot. */
export const sgExtra = (n) => (n ? 8 + n * 30 + 26 : 0)

/** Where the window of rows starts, so the highlighted row is in view and the window never runs past the end. */
export function windowOff(off, sel, n, rows = SG_ROWS) {
  let o = off
  if (sel < o) o = sel
  if (sel >= o + rows) o = sel - rows + 1
  return Math.max(0, Math.min(o, Math.max(0, n - rows)))
}

/** Where the highlight goes for a key: the arrows wrap round, a page moves by a window, Home and End go to the ends. */
export function nextSel(sel, key, n, rows = SG_ROWS) {
  if (!n) return 0
  switch (key) {
    case 'ArrowDown':
      return (sel + 1) % n
    case 'ArrowUp':
      return (sel - 1 + n) % n
    case 'PageDown':
      return Math.min(n - 1, sel + rows)
    case 'PageUp':
      return Math.max(0, sel - rows)
    case 'Home':
      return 0
    case 'End':
      return n - 1
    default:
      return sel
  }
}

/** A text cut to fit `w` (measured by `measure`): the end gets an ellipsis, or (a file's name) the middle, so its start and its extension both stay. */
export function fit(measure, s, w, mode = 'end') {
  const t = String(s)
  if (measure(t) <= w) return t
  if (w <= measure('…')) return ''
  if (mode === 'middle') {
    for (let keep = t.length - 1; keep > 2; keep--) {
      const a = Math.ceil(keep * 0.62),
        c = `${t.slice(0, a).trimEnd()}…${t.slice(t.length - (keep - a))}`
      if (measure(c) <= w) return c
    }
  }
  let u = t
  while (u.length > 1 && measure(`${u}…`) > w) u = u.slice(0, -1)
  return `${u.trimEnd()}…`
}

/** A file's path as its name and where it is: "notes/2026/plan.md" -> { name: "plan.md", dir: "notes/2026" }. */
export function fileParts(path) {
  const p = String(path).replace(/\/+$/, ''),
    i = p.lastIndexOf('/')
  return i < 0 ? { name: p, dir: '' } : { name: p.slice(i + 1), dir: p.slice(0, i) }
}

/** What a row says, in three parts: its name, a quiet hint, and what kind of thing it is (shown at the right). */
export function partsOf(it) {
  if (it.k === 'ment') return { name: it.name ?? it.a, hint: it.hint || '', kind: it.kind || '' }
  return { name: it.a, hint: it.b || '', kind: it.kind || '' } // a / command, or a row of a picker
}

/**
 * The columns of the visible rows, so every row lines up: the names (as wide as the longest, but never more than half the list), then the hints, then the
 * kinds at the right edge. `m` measures a text at the size of its column.
 */
export function columns(rows, inner, m) {
  const parts = rows.map(partsOf),
    kindW = Math.max(0, ...parts.map((p) => (p.kind ? m.kind(p.kind) : 0))),
    nameMax = Math.max(120, Math.floor(inner * 0.5)),
    nameW = Math.min(nameMax, Math.max(60, ...parts.map((p) => m.name(p.name)))),
    kindRoom = kindW ? kindW + 16 : 0,
    hintX = nameW + 18
  return { parts, nameW, kindW, hintX, hintW: Math.max(0, inner - hintX - kindRoom) }
}
