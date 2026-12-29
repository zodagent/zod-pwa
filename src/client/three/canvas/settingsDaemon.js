// Settings > Your browser > the Zod daemon: its download, and Start / Pause / Resume / Restart / Quit through the app's own server (/api/daemon).
// The app talks to the daemon with the daemon's own token; the page never sees it.

import { dirty } from './appState.js'
import { toast } from './chatActions.js'
import { note } from './chatSay.js'
import { createFeed, feedView, feedWords } from './daemonActivity.js'
import { openDownload } from './daemonNeeded.js'
import { setupSteps } from './daemonSetup.js'
import { every } from './renderCore.js'

// What the daemon is doing now, asked of the hub every few seconds while this section is open: { running, paired, version, port, paused, extension }.
const D = { v: null, t: 0 }
async function load(force, ms = 4000) {
  if (!force && D.t && performance.now() - D.t < ms) return
  D.t = performance.now() || 1
  try {
    const j = await (await fetch('/api/daemon')).json()
    D.v = j
  } catch {
    D.v = { running: false, paired: false, unreachable: true }
  }
  dirty()
}

// Who is using the daemon and what they called (/api/daemon/activity): asked while the header plug or the card is drawn, only while the daemon is paired
// and the page is shown. One timer for the life of the page (renderCore's every(): it ends with the page), which asks when the feed says it is due (2 s while
// things change, 10 s when quiet, rarely when this daemon has no feed). The hub passes the call through (a page cannot hold the daemon's event stream).
const feed = createFeed({
  fetchImpl: (url) => fetch(url),
  onChange: () => dirty(),
  onFail: (it, n) => {
    const who = it.client ? ` (${it.client})` : ''
    const why = it.error ? `: ${String(it.error).slice(0, 100)}` : ''
    note('warning', `Daemon tool failed: ${it.tool}${who}${why}${n > 1 ? ` and ${n - 1} more` : ''}`)
  },
})
let watching = false
function watch() {
  if (watching) return
  watching = true
  every(() => {
    if (document.hidden) return
    if (!(D.v?.running && D.v.paired)) {
      // no daemon to ask (or this browser is not connected): nothing is held from an earlier one
      if (feed.state.loaded || feed.state.unsupported || feed.state.error) feed.reset()
      return
    }
    feed.tickPulse()
    if (feed.due()) void feed.poll()
  }, 2000)
}

/** What the card shows of the daemon's activity: { status, error, pulse, clients, calls } (see daemonActivity.js). */
export function daemonActivity() {
  watch()
  return feedView(feed.state, Date.now())
}

/** True while some client called the daemon in the last 10 s: the header plug pulses. */
export function daemonPulse() {
  watch()
  return feed.state.pulse
}

/** The activity in words, for the model. */
export const daemonActivityWords = () => feedWords(feed.state, Date.now())

async function ask(method, action) {
  try {
    setTimeout(() => void load(true), 700) // show what the action did
    const r = await fetch(`/api/daemon${action ? `/${action}` : ''}`, { method })
    const j = await r.json()
    if (j.ok === false) return toast(j.error || 'The daemon did not answer.')
    if (action === 'unlink') return toast('Disconnected from the daemon.')
    if (action === 'quit') return toast('The daemon is stopping. Start it again here or with: zod-daemon start')
    if (action === 'restart') return toast('The daemon is restarting.')
    if (action === 'start') return toast(j.running ? 'The daemon is running.' : 'The daemon did not start.')
    if (action === 'pause') return toast('Daemon tools are paused.')
    if (action === 'resume') return toast('Daemon tools are on.')
  } catch {
    toast('Could not reach the app to ask the daemon.')
  }
}

/** Trades the code from zod-daemon pair for this browser's access (typed in the row, not in a pop-up). */
async function pair(code) {
  try {
    const j = await (
      await fetch('/api/daemon/pair', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: String(code).trim() }),
      })
    ).json()
    toast(j.ok ? 'Connected to the daemon.' : j.error || 'That did not work.', null, j.ok ? 'success' : 'danger')
  } catch {
    toast('Could not reach the app to pair.', null, 'danger')
  }
  void load(true)
}

/**
 * How the daemon stands, for the header's connection icon: { color, kind, title, act, ok }. The same facts as the Settings rows, read live (every 10 s, only
 * while the header is drawn). act says what pressing it does: 'install' (nothing runs), 'pair' (it runs but this app is not connected), or 'settings'; ok means all is well.
 */
export function daemonBadge() {
  void load(false, 10000)
  watch()
  const j = D.v
  // titles are short: they are shown as a toast on the icon, in a panel only a few hundred pixels wide
  if (!j) return { color: '#8c8a84', kind: 'info', title: 'Checking the daemon…', act: 'settings', ok: false }
  if (!j.running)
    return { color: RED, kind: 'danger', title: 'Daemon not running: zod-daemon start', act: 'install', ok: false }
  if (!j.paired)
    return { color: AMBER, kind: 'warning', title: 'Daemon found: connecting this app…', act: 'pair', ok: false }
  if (j.paused) return { color: AMBER, kind: 'warning', title: 'Daemon tools are paused', act: 'settings', ok: false }
  if (!j.extension?.connected)
    return { color: AMBER, kind: 'warning', title: 'Daemon connected, Chrome is not', act: 'settings', ok: false }
  return { color: GREEN, kind: 'success', title: 'Connected to the daemon and Chrome', act: 'settings', ok: true }
}

/**
 * What the Computer and Chrome card shows: the headline, the status lines, the next steps as buttons, and whether it asks for a pairing code.
 * { badge, rows: [{ l, value, valueColor, d }], acts: [{ label, fn, danger? }], needsCode, pair }
 */
export function daemonView() {
  const badge = daemonBadge()
  if (!(D.v?.running && D.v.paired && D.v.extension?.connected)) void load(false, 2500) // while the setup is open, notice each step the moment it is done
  const j = D.v
  const up = !!j?.running
  const paired = !!j?.paired
  /** @type {{ label: string, fn: () => unknown, danger?: boolean }[]} */
  const acts = []
  if (j && !up) acts.push({ label: 'Install the daemon', fn: openDownload })
  if (paired && !j.extension?.connected) acts.push({ label: 'Install the Chrome extension', fn: openDownload })
  if (paired) {
    acts.push({
      label: j.paused ? 'Turn tools on' : 'Pause tools',
      fn: () => void ask('POST', j.paused ? 'resume' : 'pause'),
    })
    acts.push({ label: 'Restart the daemon', fn: () => void ask('POST', 'restart') })
    acts.push({ label: 'Disconnect this browser', fn: () => void ask('POST', 'unlink'), danger: true })
    acts.push({ label: 'Quit the daemon', fn: () => void ask('POST', 'quit'), danger: true })
  }
  acts.push({ label: 'Check again', fn: () => void load(true) })
  return {
    badge,
    rows: statusRows(j),
    acts,
    needsCode: up && !paired,
    pair,
    steps: setupSteps(j),
    activity: up && paired ? daemonActivity() : null,
    allSet: up && paired && !!j.extension?.connected,
  }
}

const row = (l, d, label, method, action) => ({ t: 'button', l, d, label, fn: () => void ask(method, action) })

const GREEN = '#4ec27a'
const AMBER = '#d99a1f'
const RED = '#e5534b'
const state = (value, valueColor, d) => ({ value, valueColor, d })

/** The status lines: each says how it stands in a coloured word (green up, amber half-way, red down) with the details under it. */
function statusRows(j) {
  if (!j) return [{ t: 'info', l: 'Daemon', ...state('Checking…', '#8c8a84', '') }]
  if (!j.running)
    return [
      {
        t: 'info',
        l: 'Daemon',
        ...state(
          'Not running',
          RED,
          j.installed
            ? 'Start it: zod-daemon start'
            : 'It is not installed on this computer, or this page cannot see it.',
        ),
      },
    ]
  if (!j.paired)
    return [
      {
        t: 'info',
        l: 'Daemon',
        ...state(
          'Running, not connected',
          AMBER,
          `${j.version ? `Version ${j.version}. ` : ''}Type its pairing code below, or run zod-daemon open.`,
        ),
      },
    ]
  const ext = j.extension?.connected
  return [
    { t: 'info', l: 'Daemon', ...state('Connected', GREEN, `Version ${j.version} · port ${j.port}`) },
    {
      t: 'info',
      l: 'Chrome extension',
      ...(ext
        ? state('Connected', GREEN, j.extension.version ? `Extension ${j.extension.version}` : '')
        : state('Not connected', AMBER, 'Install the extension and keep Chrome open: it pairs by itself.')),
    },
  ]
}

export const daemonRows = () => {
  void load()
  const j = D.v
  const up = !!j?.running
  const paired = !!j?.paired
  const extension = paired && !j.extension?.connected
  return [
    ...statusRows(j),
    ...(!up
      ? [
          {
            t: 'button',
            l: 'Install the desktop daemon',
            d: 'A small open-source program that gives Zod your Chrome, your files, a terminal and routines. One command installs it.',
            label: 'Open the download page',
            fn: openDownload,
          },
        ]
      : []),
    ...(extension
      ? [
          {
            t: 'button',
            l: 'Install the Chrome extension',
            d: 'The daemon is here, but Chrome is not connected to it.',
            label: 'Open the download page',
            fn: openDownload,
          },
        ]
      : []),
    ...(up && !paired
      ? [
          {
            t: 'input',
            l: 'Connect to the daemon',
            d: 'Type the code that zod-daemon pair prints and press Enter. Or run zod-daemon open and skip this.',
            key: 'daemonPairCode',
            ph: 'Pairing code, then Enter',
            apply: pair,
          },
        ]
      : []),
    ...(paired
      ? [
          {
            t: 'toggle',
            l: 'Daemon tools',
            d: 'Off pauses every tool (Chrome, files, shell, routines); the daemon keeps running.',
            get: () => !D.v?.paused,
            set: (v) => {
              if (D.v) D.v.paused = !v
              void ask('POST', v ? 'resume' : 'pause')
            },
          },
          row('Restart the daemon', 'Stops it and starts a fresh copy.', 'Restart', 'POST', 'restart'),
          row('Quit the daemon', 'Ends it. Start it again with zod-daemon start.', 'Quit', 'POST', 'quit'),
          row(
            'Disconnect this browser',
            'This browser forgets its access to the daemon.',
            'Disconnect',
            'POST',
            'unlink',
          ),
        ]
      : []),
  ]
}
