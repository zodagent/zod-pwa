// ── Keyboard shortcuts the person (or Zod) adds: workspace/shortcuts.json ─────────────────────────────────────────────────────────
// { shortcuts: [{ id, keys: 'Ctrl Shift M', label: 'Morning briefing', action }] } where action is one of
//   { type: 'prompt', text, send? }   start a chat with this text in the message box (send: true sends it at once)
//   { type: 'routine', id }           run that routine now
//   { type: 'open', page }            open a page (Home, Search, Settings, Routines, Connectors, Wallpaper, Shortcuts)
// The file is the truth: the window reads it, and Zod adds or changes shortcuts through zod.app.shortcuts_save. Pure: no window, no files.

const PAGES = ['Home', 'Search', 'Settings', 'Routines', 'Connectors', 'Wallpaper', 'Shortcuts']
const ID = /^[a-z][a-z0-9_-]{0,40}$/
const MAX = 50

const NAMED = {
  enter: 'Enter',
  return: 'Enter',
  esc: 'Esc',
  escape: 'Esc',
  tab: 'Tab',
  space: 'Space',
  ' ': 'Space',
  up: 'Up',
  arrowup: 'Up',
  down: 'Down',
  arrowdown: 'Down',
  left: 'Left',
  arrowleft: 'Left',
  right: 'Right',
  arrowright: 'Right',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
}
const MODS = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmd: 'Ctrl',
  command: 'Ctrl',
  meta: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  shift: 'Shift',
}
const ORDER = ['Ctrl', 'Alt', 'Shift']

const keyName = (k) => {
  const t = String(k)
  const named = NAMED[t.toLowerCase()]
  if (named) return named
  if (/^f([1-9]|1[0-2])$/i.test(t)) return t.toUpperCase()
  return t.length === 1 ? t.toUpperCase() : ''
}

const canonical = (mods, key) => (key ? [...ORDER.filter((m) => mods.has(m)), key].join(' ') : '')

/** "ctrl+shift+m", "Cmd Shift M", "Ctrl Shift M" -> "Ctrl Shift M"; '' when it is not a key combination with Ctrl or Alt in it. */
export function normalizeKeys(text) {
  const mods = new Set()
  let key = ''
  for (const part of String(text ?? '')
    .trim()
    .split(/\s*\+\s*|\s+/)) {
    if (!part) continue
    const m = MODS[part.toLowerCase()]
    if (m) mods.add(m)
    else if (!key) key = keyName(part)
    else return ''
  }
  return mods.has('Ctrl') || mods.has('Alt') ? canonical(mods, key) : '' // a bare letter would take over typing
}

/** The combination a key press makes, in the same words (a KeyboardEvent, or anything with its fields). */
export function comboOf(e) {
  const mods = new Set()
  if (e.ctrlKey || e.metaKey) mods.add('Ctrl')
  if (e.altKey) mods.add('Alt')
  if (e.shiftKey) mods.add('Shift')
  return mods.has('Ctrl') || mods.has('Alt') ? canonical(mods, keyName(e.key)) : ''
}

// what the window already does with these, and what the browser keeps for itself
const BUILT_IN = [
  'Ctrl K',
  'Ctrl ,',
  'Alt N',
  'Ctrl E',
  'Ctrl Enter',
  'Ctrl \\',
  'Ctrl I',
  'Ctrl Shift K',
  'Ctrl Shift A',
  'Ctrl Shift O',
  'Ctrl Shift L',
  'Ctrl Shift H',
  'Ctrl B',
  'Alt Up',
  'Alt Down',
  'Alt Left',
  'Alt Right',
  'Alt C',
  'Ctrl /',
  'Esc',
  ...Array.from({ length: 8 }, (_, i) => `Ctrl ${i + 1}`),
]
const BROWSER = [
  'W',
  'T',
  'N',
  'R',
  'Q',
  'P',
  'F',
  'L',
  'D',
  'S',
  'A',
  'C',
  'V',
  'X',
  'Z',
  'Y',
  'U',
  'J',
  'H',
  'O',
  'Tab',
  'F4',
  'F5',
].flatMap((k) =>
  [`Ctrl ${k}`, `Ctrl Shift ${k}`].filter(
    (c) =>
      c !== 'Ctrl Shift K' &&
      c !== 'Ctrl Shift A' &&
      c !== 'Ctrl Shift O' &&
      c !== 'Ctrl Shift L' &&
      c !== 'Ctrl Shift H',
  ),
)
const RESERVED = new Set([...BUILT_IN, ...BROWSER, 'Alt F4', 'Alt Tab'])

/** Whether the window or the browser already uses this combination. */
export const reserved = (keys) => RESERVED.has(normalizeKeys(keys))

/** What is wrong with one shortcut, in words, or '' when it can be kept. */
export function shortcutProblem(s) {
  if (!s || typeof s !== 'object') return 'a shortcut is { id, keys, label, action }'
  if (!ID.test(String(s.id))) return 'the id is lower case letters, digits, - or _ (like morning-briefing)'
  const label = String(s.label ?? '').trim()
  if (!label || label.length > 60) return 'the label says what it does, up to 60 characters'
  const keys = normalizeKeys(s.keys)
  if (!keys) return `"${s.keys}" is not a key combination with Ctrl or Alt in it (like Ctrl Shift M)`
  if (RESERVED.has(keys)) return `${keys} is already used by Zod or the browser: choose another`
  const a = s.action
  if (!a || typeof a !== 'object')
    return 'the action is { type: prompt, text } or { type: routine, id } or { type: open, page }'
  if (a.type === 'prompt')
    return String(a.text ?? '').trim() && String(a.text).length <= 2000
      ? ''
      : 'a prompt action needs text (up to 2000 characters)'
  if (a.type === 'routine')
    return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(String(a.id)) ? '' : 'a routine action needs the routine id'
  if (a.type === 'open') return PAGES.includes(a.page) ? '' : `a page to open is one of: ${PAGES.join(', ')}`
  return 'the action type is prompt, routine or open'
}

/** The shortcuts in a file's text: the valid ones, keys written the canonical way, each combination once (the first wins). */
export function parseShortcuts(text) {
  let list = []
  try {
    const d = JSON.parse(String(text ?? ''))
    list = Array.isArray(d) ? d : Array.isArray(d?.shortcuts) ? d.shortcuts : []
  } catch {
    return []
  }
  const seen = new Set()
  const out = []
  for (const s of list.slice(0, MAX)) {
    if (shortcutProblem(s)) continue
    const keys = normalizeKeys(s.keys)
    if (seen.has(keys)) continue
    seen.add(keys)
    out.push({ id: s.id, keys, label: String(s.label).trim(), action: { ...s.action } })
  }
  return out
}

/** The file text for a list of shortcuts. */
export const shortcutsText = (list) => `${JSON.stringify({ shortcuts: list }, null, 2)}\n`

/** The list with `s` added, or replacing the one with its id; throws why not (a bad shortcut, a combination another one has, too many). */
export function withShortcut(list, s) {
  const problem = shortcutProblem(s)
  if (problem) throw new Error(problem)
  const keys = normalizeKeys(s.keys)
  const clash = list.find((x) => x.keys === keys && x.id !== s.id)
  if (clash) throw new Error(`${keys} is already "${clash.label}" (${clash.id}): remove it first or choose other keys`)
  const next = { id: s.id, keys, label: String(s.label).trim(), action: { ...s.action } }
  const rest = list.filter((x) => x.id !== s.id)
  if (rest.length >= MAX) throw new Error(`at most ${MAX} shortcuts`)
  return [...rest, next]
}
