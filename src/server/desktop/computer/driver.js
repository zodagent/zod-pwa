// ── computer: see the screen and press keys and buttons, the same few actions on every desktop ───────────────────────────────────────────
// One function turns an action (screenshot, click, type, key, scroll) into the commands this computer's own tools understand. Nothing here
// runs anything: planAction() returns argument lists (never a shell string), runSteps() starts them. Values the person or a model supplied
// (coordinates, text) are checked first and are only ever an argument, or an environment variable for PowerShell, never part of a script.
//   Windows        PowerShell (System.Drawing, user32, SendKeys)
//   macOS          screencapture, cliclick
//   Linux X11      maim | scrot | import, xdotool
//   Linux Wayland  grim | the desktop portal (GNOME) | spectacle, ydotool (and wtype for text)
import { join } from 'node:path'

const MAX_TEXT = 2000
const COORD_MAX = 30000
/** The step run.js answers with the desktop portal (GNOME's Wayland session allows no other silent capture). */
export const PORTAL_SHOT = '@portal-screenshot'

/** @returns {'windows'|'macos'|'x11'|'wayland'|'unknown'} */
export function detectSession({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'macos'
  if (platform !== 'linux') return 'unknown'
  const type = String(env.XDG_SESSION_TYPE || '').toLowerCase()
  if (type === 'wayland' || env.WAYLAND_DISPLAY) return 'wayland'
  if (type === 'x11' || env.DISPLAY) return 'x11'
  return 'unknown'
}

// ydotool takes Linux input event codes: name -> code
const KEYS = {
  esc: 1,
  escape: 1,
  tab: 15,
  enter: 28,
  return: 28,
  backspace: 14,
  space: 57,
  delete: 111,
  home: 102,
  end: 107,
  pageup: 104,
  pagedown: 109,
  up: 103,
  left: 105,
  right: 106,
  down: 108,
  ctrl: 29,
  control: 29,
  shift: 42,
  alt: 56,
  super: 125,
  meta: 125,
  win: 125,
  cmd: 125,
}
const ROW = {
  q: 16,
  w: 17,
  e: 18,
  r: 19,
  t: 20,
  y: 21,
  u: 22,
  i: 23,
  o: 24,
  p: 25,
  a: 30,
  s: 31,
  d: 32,
  f: 33,
  g: 34,
  h: 35,
  j: 36,
  k: 37,
  l: 38,
  z: 44,
  x: 45,
  c: 46,
  v: 47,
  b: 48,
  n: 49,
  m: 50,
}
for (const [k, v] of Object.entries(ROW)) KEYS[k] = v
'1234567890'.split('').forEach((d, i) => {
  KEYS[d] = 2 + i
})
for (let i = 1; i <= 12; i++) KEYS[`f${i}`] = i <= 10 ? 58 + i : 66 + i

const MODS = new Set(['ctrl', 'control', 'shift', 'alt', 'super', 'meta', 'win', 'cmd'])
const num = (v, name) => {
  const n = Number(v)
  if (!Number.isFinite(n) || Math.abs(n) > COORD_MAX) throw new Error(`${name} must be a number within ±${COORD_MAX}`)
  return Math.round(n)
}
const point = (a) => ({ x: num(a.x, 'x'), y: num(a.y, 'y') })
const combo = (text) => {
  const parts = String(text || '')
    .toLowerCase()
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length || parts.length > 5) throw new Error('key is like "enter", "ctrl+c" or "alt+tab"')
  for (const p of parts) if (!(p in KEYS) && p.length !== 1) throw new Error(`unknown key "${p}"`)
  return parts
}
const text = (v) => {
  const t = String(v ?? '')
  if (!t) throw new Error('type needs some text')
  if (t.length > MAX_TEXT) throw new Error(`type takes at most ${MAX_TEXT} characters at a time`)
  return t
}
const first = (have, names) => names.find((n) => have(n)) || null

const PS = (script, env = {}) => ({ cmd: ['powershell', '-NoProfile', '-NonInteractive', '-Command', script], env })
const WIN_MOUSE =
  'Add-Type -Name N -Namespace Z -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(int f,int dx,int dy,int d,int e);\';'
const WIN_FLAGS = { left: [2, 4], right: [8, 16], middle: [32, 64] }
const SENDKEYS = {
  enter: '{ENTER}',
  return: '{ENTER}',
  tab: '{TAB}',
  esc: '{ESC}',
  escape: '{ESC}',
  backspace: '{BACKSPACE}',
  delete: '{DELETE}',
  up: '{UP}',
  down: '{DOWN}',
  left: '{LEFT}',
  right: '{RIGHT}',
  home: '{HOME}',
  end: '{END}',
  pageup: '{PGUP}',
  pagedown: '{PGDN}',
  space: ' ',
}

function windows(action, a, out) {
  if (action === 'screenshot')
    return [
      PS(
        'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save($env:ZOD_OUT,[System.Drawing.Imaging.ImageFormat]::Png)',
        { ZOD_OUT: out },
      ),
    ]
  if (action === 'click' || action === 'move') {
    const { x, y } = point(a)
    const [down, up] = WIN_FLAGS[a.button || 'left'] || WIN_FLAGS.left
    const clicks = action === 'move' ? 0 : a.double ? 2 : 1
    const press = Array.from(
      { length: clicks },
      () => `[Z.N]::mouse_event(${down},0,0,0,0); [Z.N]::mouse_event(${up},0,0,0,0);`,
    ).join(' ')
    return [PS(`${WIN_MOUSE} [Z.N]::SetCursorPos(${x},${y}); ${press}`)]
  }
  if (action === 'type')
    return [
      PS(
        "Add-Type -AssemblyName System.Windows.Forms; $t=[regex]::Replace($env:ZOD_TEXT,'[+^%~(){}\\[\\]]','{$0}'); [System.Windows.Forms.SendKeys]::SendWait($t)",
        { ZOD_TEXT: text(a.text) },
      ),
    ]
  if (action === 'key') {
    const parts = combo(a.key)
    const mods = parts
      .filter((p) => MODS.has(p))
      .map((p) => ({ ctrl: '^', control: '^', shift: '+', alt: '%' })[p] || '')
    const key = parts.find((p) => !MODS.has(p)) || ''
    const body = SENDKEYS[key] || (key.startsWith('f') && key.length > 1 ? `{${key.toUpperCase()}}` : key)
    return [
      PS('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:ZOD_KEYS)', {
        ZOD_KEYS: mods.join('') + body,
      }),
    ]
  }
  const dy = num(a.dy ?? 0, 'dy')
  return [PS(`${WIN_MOUSE} [Z.N]::mouse_event(2048,0,0,${-dy * 120},0)`)]
}

const MAC_NAMES = {
  enter: 'return',
  return: 'return',
  esc: 'esc',
  escape: 'esc',
  tab: 'tab',
  space: 'space',
  backspace: 'delete',
  delete: 'fwd-delete',
  up: 'arrow-up',
  down: 'arrow-down',
  left: 'arrow-left',
  right: 'arrow-right',
}
const MAC_MODS = {
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  cmd: 'cmd',
  super: 'cmd',
  meta: 'cmd',
  win: 'cmd',
}
function macos(action, a, out, have) {
  if (action === 'screenshot') return [{ cmd: ['screencapture', '-x', out] }]
  if (!have('cliclick')) throw new Error('cliclick is needed to control this Mac (brew install cliclick)')
  if (action === 'click' || action === 'move') {
    const { x, y } = point(a)
    const verb = action === 'move' ? 'm' : a.button === 'right' ? 'rc' : a.double ? 'dc' : 'c'
    return [{ cmd: ['cliclick', `${verb}:${x},${y}`] }]
  }
  if (action === 'type') return [{ cmd: ['cliclick', `t:${text(a.text)}`] }]
  if (action === 'key') {
    const parts = combo(a.key)
    const mods = parts.filter((p) => MODS.has(p)).map((p) => MAC_MODS[p])
    const key = parts.find((p) => !MODS.has(p))
    const cmd = ['cliclick']
    if (mods.length) cmd.push(`kd:${mods.join(',')}`)
    cmd.push(MAC_NAMES[key] ? `kp:${MAC_NAMES[key]}` : `t:${key}`)
    if (mods.length) cmd.push(`ku:${mods.join(',')}`)
    return [{ cmd }]
  }
  throw new Error('scrolling is not available on macOS with cliclick')
}

const wheel = (n) => String(Math.min(30, Math.ceil(Math.abs(n) / 120) || 1))
function x11(action, a, out, have) {
  if (action === 'screenshot') {
    const tool = first(have, ['maim', 'scrot', 'import'])
    if (!tool) throw new Error('a screenshot tool is needed (install maim, scrot or imagemagick)')
    return [
      {
        cmd:
          tool === 'maim'
            ? ['maim', out]
            : tool === 'scrot'
              ? ['scrot', '-o', out]
              : ['import', '-window', 'root', out],
      },
    ]
  }
  if (!have('xdotool')) throw new Error('xdotool is needed to control this desktop')
  if (action === 'click' || action === 'move') {
    const { x, y } = point(a)
    const steps = [{ cmd: ['xdotool', 'mousemove', String(x), String(y)] }]
    if (action === 'click')
      steps.push({
        cmd: [
          'xdotool',
          'click',
          ...(a.double ? ['--repeat', '2'] : []),
          a.button === 'right' ? '3' : a.button === 'middle' ? '2' : '1',
        ],
      })
    return steps
  }
  if (action === 'type') return [{ cmd: ['xdotool', 'type', '--delay', '12', '--', text(a.text)] }]
  if (action === 'key') return [{ cmd: ['xdotool', 'key', '--', combo(a.key).join('+')] }]
  const dy = num(a.dy ?? 0, 'dy')
  const dx = num(a.dx ?? 0, 'dx')
  const steps = []
  if (dy) steps.push({ cmd: ['xdotool', 'click', '--repeat', wheel(dy), dy > 0 ? '5' : '4'] })
  if (dx) steps.push({ cmd: ['xdotool', 'click', '--repeat', wheel(dx), dx > 0 ? '7' : '6'] })
  return steps
}

function waylandShot(out, have, desktop) {
  if (have('grim') && !/gnome|ubuntu|unity/i.test(desktop)) return [{ cmd: ['grim', out] }]
  if (/gnome|ubuntu|unity/i.test(desktop) && have('gdbus')) return [{ cmd: [PORTAL_SHOT, out] }]
  const tool = first(have, ['grim', 'spectacle', 'gnome-screenshot'])
  if (!tool) throw new Error('a screenshot tool is needed (grim, spectacle, or the desktop portal with gdbus)')
  return [
    {
      cmd:
        tool === 'grim'
          ? ['grim', out]
          : tool === 'spectacle'
            ? ['spectacle', '-b', '-n', '-o', out]
            : ['gnome-screenshot', '-f', out],
    },
  ]
}

function wayland(action, a, out, have, desktop) {
  if (action === 'screenshot') return waylandShot(out, have, desktop)
  if (action === 'type' && have('wtype') && !/gnome|ubuntu|unity/i.test(desktop))
    return [{ cmd: ['wtype', '--', text(a.text)] }]
  if (!have('ydotool')) throw new Error('ydotool is needed to control a Wayland desktop (run the Zod computer setup)')
  if (action === 'click' || action === 'move') {
    const { x, y } = point(a)
    const steps = [{ cmd: ['ydotool', 'mousemove', '--absolute', '-x', String(x), '-y', String(y)] }]
    const code = a.button === 'right' ? '0xC1' : a.button === 'middle' ? '0xC2' : '0xC0'
    if (action === 'click') for (let i = 0; i < (a.double ? 2 : 1); i++) steps.push({ cmd: ['ydotool', 'click', code] })
    return steps
  }
  if (action === 'type') return [{ cmd: ['ydotool', 'type', '--', text(a.text)] }]
  if (action === 'key') {
    const codes = combo(a.key).map((p) => KEYS[p])
    if (codes.some((c) => c === undefined)) throw new Error(`unknown key in "${a.key}"`)
    return [{ cmd: ['ydotool', 'key', ...codes.map((c) => `${c}:1`), ...[...codes].reverse().map((c) => `${c}:0`)] }]
  }
  const dy = num(a.dy ?? 0, 'dy')
  const dx = num(a.dx ?? 0, 'dx')
  return [
    {
      cmd: ['ydotool', 'mousemove', '--wheel', '-x', String(Math.round(dx / 120)), '-y', String(Math.round(-dy / 120))],
    },
  ]
}

/**
 * The commands for one action: [{ cmd: string[], env?: object }], or throws a plain sentence saying what is missing or wrong.
 * @param {'screenshot'|'click'|'move'|'type'|'key'|'scroll'} action
 * @param {Record<string, any>} args
 * @param {{ session?: string, have?: (name: string) => boolean, dir?: string, desktop?: string }} [o]
 */
export function planAction(
  action,
  args = {},
  { session = detectSession(), have = () => false, dir = '', desktop = '' } = {},
) {
  if (!['screenshot', 'click', 'move', 'type', 'key', 'scroll'].includes(action))
    throw new Error(`unknown action ${action}`)
  const out = action === 'screenshot' ? String(args.path || join(dir || '.', `screen-${Date.now()}.png`)) : ''
  if (session === 'windows') return windows(action, args, out)
  if (session === 'macos') return macos(action, args, out, have)
  if (session === 'x11') return x11(action, args, out, have)
  if (session === 'wayland') return wayland(action, args, out, have, desktop)
  throw new Error('no desktop to control: there is no display on this computer (no X11 or Wayland session)')
}

/** The tools of this desktop, for the doctor to report. */
export const toolsFor = (session) =>
  ({
    windows: ['powershell'],
    macos: ['screencapture', 'cliclick'],
    x11: ['xdotool', 'maim', 'scrot', 'import'],
    wayland: ['ydotool', 'gdbus', 'grim', 'spectacle', 'wtype'],
    unknown: [],
  })[session] || []

/** Starts each step in turn; stops at the first one that fails. `spawn(cmd, env)` -> { code, out, err }. */
export async function runSteps(steps, spawn) {
  let last = { code: 0, out: '', err: '' }
  for (const s of steps) {
    last = await spawn(s.cmd, s.env || {})
    if (last.code !== 0) return { ok: false, ...last }
  }
  return { ok: true, ...last }
}
