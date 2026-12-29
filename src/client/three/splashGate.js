// The splash does the setup work. While the page loads it looks for the Zod daemon on this computer; when the daemon is running and this browser is
// paired with it, the splash goes away as it always did and nothing here shows. When something is missing, the splash stays and does the work itself:
// it shows the one line to install the daemon for this computer with a Copy button, notices by itself when the daemon starts, connects this browser
// to it (a pairing another tab of this browser already made is taken in, or the person types the code), and then lets the page in.
//
// The daemon owns the work and the storage; this is only the front end telling the person what is missing. "Skip for now" is a transitional exit
// for as long as the browser hub is still the fallback; remove it with the hub.
import { installCommand } from './canvas/daemonSetup.js'

export const ALLOW_SKIP = true
const SKIP_KEY = 'zod:gateSkip' // sessionStorage: skipped in this tab, so a reload does not ask again
const ADOPT_KEY = 'zod:gateAdopt' // sessionStorage: one reload to take in a pairing another tab made, never a loop
const SECRETS_KEY = 'zod-browser:secrets'

/**
 * Whether the splash waits for the daemon at all. Not on a page that is asked for the browser hub or a Zod server, with ?gate=off, with no browser hub
 * to ask, or after "Skip for now" in this tab.
 */
export function shouldGate(win) {
  try {
    if (/[?&](gate=off|hub=(browser|server))\b/.test(win.location.search)) return false
    if (!win.__zodBrowserHub) return false
    return !win.sessionStorage.getItem(SKIP_KEY)
  } catch {
    return false
  }
}

/** Whether another tab of this browser has already paired with the daemon (its access is in the shared storage): this tab only has to reload to use it. */
export function adoptable(j, secretsJson) {
  if (!j?.running || j.paired) return false
  try {
    return !!JSON.parse(secretsJson || '{}')?.daemon
  } catch {
    return false
  }
}

/**
 * What the splash shows for what the daemon says (the answer of /api/daemon, or null while it is not known).
 * { phase: 'checking' | 'install' | 'connect' | 'ready', headline, steps: [{ title, detail, state: 'done' | 'now' | 'wait', cmd? }] }
 */
export function gateView(j, command = installCommand()) {
  if (!j) return { phase: 'checking', headline: 'Looking for the daemon…', steps: [] }
  const running = !!j.running
  if (running && j.paired) return { phase: 'ready', headline: 'Connected.', steps: [] }
  return {
    phase: running ? 'connect' : 'install',
    headline: running ? 'Found the daemon. Connecting this app to it.' : 'Zod needs its daemon on this computer.',
    steps: [
      {
        title: 'Install the daemon',
        detail: running
          ? `It is running${j.version ? ` (version ${j.version})` : ''}.`
          : 'Paste this in a terminal. It installs, starts at login and opens this app already connected.',
        state: running ? 'done' : 'now',
        ...(running ? {} : { cmd: command }),
      },
      {
        title: 'Connect this app',
        detail: running
          ? 'Run zod-daemon open to open this app already connected, or type the code that zod-daemon pair prints.'
          : 'Automatic once the daemon is running.',
        state: running ? 'now' : 'wait',
      },
    ].filter((x) => x.state !== 'wait'),
  }
}

const CSS = `
#zboot.zsu-on .zg,#zboot.zsu-on .zbb,#zboot.zsu-on .zs{display:none}
#zsetup{width:100%;max-width:400px;font:400 13px/1.45 Inter,"Segoe UI",Arial,sans-serif;color:var(--zi,var(--ink))}
#zsetup h2{margin:0 0 14px;font:600 15px/1.35 Inter,"Segoe UI",Arial,sans-serif}
#zsetup ol{list-style:none;margin:0;padding:0}
#zsetup li{display:grid;grid-template-columns:16px 1fr;gap:1px 6px;margin:0 0 12px}
#zsetup .zk{grid-row:1/3;font-size:12px;line-height:1.7;color:var(--za,var(--ac))}
#zsetup li.now .zk{animation:zsup 1.4s ease-in-out infinite}
#zsetup b{font-weight:500}
#zsetup .zd{color:var(--mut,rgba(244,242,236,.55));font-size:12px}
#zsetup .zc{display:flex;gap:6px;align-items:center;margin-top:6px}
#zsetup li .zc{grid-column:2}
#zsetup [hidden]{display:none}
#zsetup code{flex:1;min-width:0;padding:6px 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--zi,var(--ink)) 14%,transparent);background:color-mix(in srgb,var(--zi,var(--ink)) 5%,transparent);font:400 11.5px/1.4 "JetBrains Mono","DejaVu Sans Mono",Consolas,monospace;word-break:break-all;user-select:all}
#zsetup button,#zsetup input{font:inherit;color:inherit}
#zsetup button{cursor:pointer;height:30px;border:1px solid color-mix(in srgb,var(--zi,var(--ink)) 20%,transparent);background:transparent;border-radius:8px;padding:0 12px;font-size:12px}
#zsetup button:hover,#zsetup button:focus-visible{border-color:var(--za,var(--ac))}
#zsetup input{flex:1;min-width:0;height:30px;box-sizing:border-box;padding:0 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--zi,var(--ink)) 20%,transparent);background:transparent;font-size:12px}
#zsetup .zm2{margin:8px 0 0;min-height:1.4em;font-size:12px;color:var(--mut,rgba(244,242,236,.55))}
#zsetup .zskip{height:auto;margin-top:6px;border:0;padding:2px 0;font-size:12px;color:var(--mut,rgba(244,242,236,.55));text-decoration:underline}
@keyframes zsup{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){#zsetup li.now .zk{animation:none}}
`

const SYMBOL = { done: '✓', now: '●', wait: '○' }

/** @returns {any} */
const el = (doc, tag, props = {}, ...kids) => {
  const n = Object.assign(doc.createElement(tag), props)
  n.append(...kids)
  return n
}

/** A command in a box with a Copy button next to it. */
function commandRow(win, cmd) {
  const doc = win.document
  const copy = el(doc, 'button', { type: 'button', textContent: 'Copy' })
  copy.onclick = async () => {
    try {
      await win.navigator.clipboard.writeText(cmd)
      copy.textContent = 'Copied'
    } catch {
      copy.textContent = 'Select and copy'
    }
  }
  return el(doc, 'div', { className: 'zc' }, el(doc, 'code', { textContent: cmd }), copy)
}

function stepItem(win, s) {
  const doc = win.document
  const li = el(
    doc,
    'li',
    { className: s.state },
    el(doc, 'span', { className: 'zk', textContent: SYMBOL[s.state] }),
    el(doc, 'span', {}, el(doc, 'b', { textContent: s.title })),
    el(doc, 'span', { className: 'zd', textContent: s.detail }),
  )
  if (s.cmd) li.append(commandRow(win, s.cmd))
  return li
}

/** The panel inside the splash: the steps, the pairing-code row, a status line and the way out. `on` says what the buttons do. */
function buildPanel(win, on) {
  const doc = win.document
  const list = el(doc, 'div')
  const status = el(doc, 'p', { className: 'zm2' })
  status.setAttribute('aria-live', 'polite')
  const input = el(doc, 'input', { placeholder: 'Pairing code', autocomplete: 'off', spellcheck: false })
  input.setAttribute('aria-label', 'Pairing code')
  const go = el(doc, 'button', { type: 'button', textContent: 'Connect' })
  const submit = () => input.value.trim() && on.pair(input.value.trim())
  go.onclick = submit
  input.onkeydown = (e) => e.key === 'Enter' && submit()
  const codeRow = el(doc, 'div', { className: 'zc', hidden: true }, input, go)
  const panel = el(doc, 'section', { id: 'zsetup' }, list, codeRow, status)
  panel.setAttribute('aria-label', 'Set up Zod')
  if (ALLOW_SKIP)
    panel.append(
      el(doc, 'button', { type: 'button', className: 'zskip', textContent: 'Skip for now', onclick: on.skip }),
    )
  return {
    panel,
    say: (text) => {
      status.textContent = text
    },
    said: () => status.textContent,
    show(v) {
      list.replaceChildren(
        el(doc, 'h2', { textContent: v.headline }),
        el(doc, 'ol', {}, ...v.steps.map((s) => stepItem(win, s))),
      )
      codeRow.hidden = v.phase !== 'connect'
    },
  }
}

/** The answer of /api/daemon, or { running: false } when it does not come in time. */
async function askDaemon(win) {
  try {
    const j = await Promise.race([
      win.fetch('/api/daemon').then((x) => x.json()),
      new Promise((_, no) => setTimeout(no, 6000)),
    ])
    return j && typeof j === 'object' ? j : { running: false }
  } catch {
    return { running: false }
  }
}

/** Trades a typed pairing code for this browser's access through the hub; the words to show come back. */
async function sendCode(win, code) {
  try {
    const r = await (
      await win.fetch('/api/daemon/pair', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    ).json()
    return r.ok ? 'Connected.' : r.error || 'That code did not work: run zod-daemon pair for a new one.'
  } catch {
    return 'Could not reach the daemon to pair.'
  }
}

const WAITING = {
  install: 'Waiting for the daemon. This page notices it by itself.',
  connect: 'Found the daemon. Waiting for this app to connect.',
}

/** Starts the gate on the page's splash. Returns a stop function, or null when the splash does not wait. Never throws. */
export function startSplashGate(win = window) {
  try {
    const splash = win.document.getElementById('zboot')
    if (!splash || !shouldGate(win)) return null
    win.__zgate = 1 // the frame loop keeps the splash up while this is set
    let stopped = false
    let timer = 0
    let tries = 0
    let ui = null
    let shown = ''

    const release = () => {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      win.removeEventListener('storage', onStorage)
      win.__zgate = 0
      ui?.panel.remove()
      splash.classList.remove('zsu-on')
    }
    const skip = () => {
      try {
        win.sessionStorage.setItem(SKIP_KEY, '1')
      } catch {}
      release()
    }
    const pair = async (code) => {
      ui?.say('Connecting…')
      ui?.say(await sendCode(win, code))
      void look()
    }
    const draw = (v, j) => {
      if (!ui) {
        win.document.head.append(el(win.document, 'style', { textContent: CSS }))
        ui = buildPanel(win, { pair, skip })
        splash.querySelector('.zm')?.append(ui.panel)
      }
      splash.classList.add('zsu-on')
      const key = `${v.phase}|${j?.version || ''}`
      if (key !== shown) {
        shown = key
        ui.show(v)
      }
      if (!ui.said() || /^(Looking|Waiting|Found)/.test(ui.said())) ui.say(WAITING[v.phase] || '')
    }
    const look = async () => {
      if (stopped) return
      const j = await askDaemon(win)
      if (stopped) return
      const v = gateView(j)
      if (v.phase === 'ready') return release()
      if (adoptable(j, win.localStorage.getItem(SECRETS_KEY)) && !win.sessionStorage.getItem(ADOPT_KEY)) {
        win.sessionStorage.setItem(ADOPT_KEY, '1')
        return win.location.reload() // another tab of this browser paired: a fresh start uses its access
      }
      draw(v, j)
      clearTimeout(timer)
      timer = Number(setTimeout(look, ++tries < 15 ? 2000 : 5000))
    }
    const onStorage = (e) => {
      if (e.key === SECRETS_KEY) void look()
    }
    win.addEventListener('storage', onStorage)
    void look()
    return release
  } catch {
    return null
  }
}
