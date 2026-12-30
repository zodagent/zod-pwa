// The splash does the setup work, and the app opens only when it is done. The page is the daemon's front end: with no daemon there is nothing to show, so while the page loads
// the splash looks for the Zod daemon on this computer and walks the person through every check, all on the one page, each ticking by itself:
//   1. the daemon runs (the one install line for this operating system, with a Copy link),   2. this browser is logged in to it,   3. its agent is up,
//   4. a password is saved,   5. the Chrome extension is connected,   6. a chat model is connected (one key; the decision model uses it too),   7. the decision model is connected.
// What is missing is filled in right there (a password, a key, the extension button) or put off with "Later"; with everything ticked or put off the app opens.
//
// After the page is open the gate keeps watching, so the screen follows the daemon: when the daemon stops or this browser is no longer logged in, the same panel comes back over the
// app (and goes away by itself when the daemon is back). A dropped extension or model is only reported (the `zod:daemon` event): it must not lock the person out of the app.
//
// Not a safety feature: ?gate=off, ?hub=browser and ?hub=server open the page without the gate (developer tools and the checks use them).

import { watchDaemon } from '../runtime/daemon-events.js'
import { detectEnv } from './canvas/daemonSetup.js'
import { colourTheme, hasColours, lookNow, randomWall, showLook, showWall, wallPage, wallPalette } from './gateLook.js'
import { buildPanel, el, PANEL_CSS } from './gatePanel.js'
import { gateView } from './gateView.js'

const SKIP_KEY = 'zod:gateLater' // localStorage: the setup steps this browser put off with "Later" (password, extension, model)
const NOEXT_KEY = 'zod:gateNoExt' // localStorage: this browser chose to go on without the extension
const ADOPT_KEY = 'zod:gateAdopt' // sessionStorage: one reload to take in a pairing another tab made, never a loop
const SECRETS_KEY = 'zod-browser:secrets'
const LOST_AFTER = 2 // answers in a row that say the daemon is gone before the panel comes back over the app
const NEXT_MS = 4000 // the next look while the app is open (15 s with the tab hidden; the daemon's stream tells of changes at once)

/**
 * Whether the splash waits for the daemon at all. Not on a page that is asked for the browser hub or a Zod server, with ?gate=off, or with no browser hub to ask.
 */
export function shouldGate(win) {
  try {
    if (/[?&](gate=off|hub=(browser|server))\b/.test(win.location.search)) return false
    return !!win.__zodBrowserHub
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

export { gateView, MIN_API } from './gateView.js'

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

async function post(win, path, body) {
  try {
    return await (
      await win.fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
    ).json()
  } catch {
    return null
  }
}

const WAITING = {
  install: 'Waiting for the daemon. This page notices it by itself.',
  login: 'Waiting for you to log in.',
  agent: 'Waiting for the daemon to start its agent. This page opens by itself.',
}

/** Tells the app what changed in what the daemon reports (not the gate's business, the page's: the plug, the chat list). Remembers the last thing it said. */
function createReporter(say) {
  const heard = { ext: null, sessions: -1, paused: null }
  return (j) => {
    if (!j?.running || !j.paired) return
    const ext = !!j.extension?.connected
    if (heard.ext !== null && heard.ext !== ext) say(ext ? 'extension-up' : 'extension-down')
    if (heard.paused !== null && heard.paused !== !!j.paused) say('paused', { paused: !!j.paused })
    if (heard.sessions !== -1 && heard.sessions !== Number(j.sessions || 0)) say('sessions')
    heard.ext = ext
    heard.paused = !!j.paused
    heard.sessions = Number(j.sessions || 0)
  }
}

/** What the panel's buttons do. `ui()` is the panel (it says things), `look()` asks the daemon again. */
function createActions(win, ui, look, setSkip, lastJ) {
  const actions = {
    wallPage: (offset, limit) => wallPage(win, offset, limit),
    async pickWall(url) {
      showWall(win, url)
      await post(win, '/api/settings/patch', { patch: { wallUrl: url, wallOn: true } })
      void look()
    },
    async wallpaper(btn) {
      if (btn) btn.textContent = 'Choosing…'
      const url = await randomWall(win)
      if (url) await actions.pickWall(url)
      else void look()
    },
    /** One of the app's looks (dark, light, the system's). */
    async theme(id) {
      await post(win, '/api/settings/patch', { patch: { appearance: id, colorTheme: 'default' } })
      void look()
    },
    wallPalette: () => wallPalette(win),
    /** A colour of one's own ("teal", "#7a5cff"): the theme is made from it, in the mode in use. */
    async colour(text, clear) {
      const t = colourTheme(win, text, lookNow(lastJ(), win).theme === 'light' ? 'light' : 'dark')
      if (!t) return ui()?.say('That is not a colour: try a name such as teal, or a code such as #7a5cff.')
      await post(win, '/api/settings/patch', { patch: { appearance: t.mode, colorTheme: 'custom' } })
      clear()
      void look()
    },
    skipExt() {
      setSkip('extension')
      void look()
    },
    skip(id) {
      setSkip(id)
      void look()
    },
    /** The provider (an address, a preset) and its key: the address is a setting, the key goes to the daemon's secrets. */
    async saveProvider({ base, key }, clear) {
      ui()?.say('Connecting…')
      const a = base ? await post(win, '/api/settings/patch', { patch: { llmBaseUrl: base } }) : { ok: true }
      const b = key ? await post(win, '/api/daemon/hub/secret', { name: 'llmApiKey', value: key }) : { ok: true }
      clear()
      ui()?.say(a?.ok && b?.ok ? '' : a?.error || b?.error || 'That was not saved.')
      void look()
    },
    /** The models the provider lists (the decision model's own ones first for `decision`). */
    async models(kind) {
      try {
        const r = await (await win.fetch(`/api/models${kind === 'decision' ? '?for=decision' : ''}`)).json()
        return Array.isArray(r?.models) ? r.models : []
      } catch {
        return []
      }
    },
    async pickModel(kind, id) {
      ui()?.say('Saving…')
      const r = await post(win, '/api/settings/patch', {
        patch: kind === 'decision' ? { decisionModel: id } : { llmModel: id },
      })
      ui()?.say(r?.ok ? '' : r?.error || 'That was not saved.')
      void look()
    },
    /** The model key: kept by the daemon (hub secrets), never in this page; one key links the chat model and the decision model. */
    async saveKey(key, clear) {
      ui()?.say('Connecting…')
      const r = await post(win, '/api/daemon/hub/secret', { name: 'llmApiKey', value: key })
      clear()
      ui()?.say(r?.ok ? '' : r?.error || 'The key was not saved.')
      void look()
    },
    async extension(btn) {
      if (btn) btn.disabled = true
      ui()?.say('Preparing the extension…')
      const r = await post(win, '/api/daemon/extension/install')
      if (btn) btn.disabled = false
      if (r?.ok)
        ui()?.say(
          `${r.opened ? 'Your browser is open at its extensions page. ' : 'Open chrome://extensions. '}Switch on Developer mode, press Load unpacked and ${r.copied ? 'paste' : 'choose'} ${r.path}. This page ticks when it connects.`,
        )
      else
        ui()?.say(`${r?.error || 'This daemon cannot do that from here.'} In a terminal: zod-daemon extension install`)
    },
    async pair(code) {
      ui()?.say('Logging in…')
      const r = await post(win, '/api/daemon/pair', { code })
      ui()?.say(r?.ok ? '' : r?.error || 'That did not work. Run zod-daemon pair for a new code.')
      void look()
    },
    async setPassword(password, clear) {
      ui()?.say('Saving…')
      const r = await post(win, '/api/daemon/password', { password })
      clear()
      ui()?.say(r?.ok ? '' : r?.error || 'The password was not saved.')
      void look()
    },
    async remote(url, password, clear) {
      ui()?.say('Connecting…')
      const r = await post(win, '/api/daemon/pair', { url, password })
      clear()
      ui()?.say(r?.ok ? 'Connected.' : r?.error || 'Could not connect to that daemon.')
      void look()
    },
    async unlink() {
      await post(win, '/api/daemon/unlink')
      ui()?.say('Looking for a daemon on this computer…')
      void look()
    },
  }
  return actions
}

/** Where the panel is: in the splash (first load) or over the app (the daemon was lost later, the app underneath made inert). */
function createMounter(win, splash0, makePanel) {
  let splash = splash0
  let rebuilt = false // the splash was taken away when the app opened and put up again for a lost daemon
  const m = { ui: null, mounted: '', shown: '', overlay: null, hold: [], styled: false }
  const style = () => {
    if (m.styled) return
    m.styled = true
    win.document.head.append(el(win.document, 'style', { textContent: PANEL_CSS }))
  }
  m.unmount = () => {
    m.ui?.mirror(null)
    m.ui?.panel.remove()
    m.overlay?.remove()
    m.overlay = null
    for (const [n, was] of m.hold) n.inert = was
    m.hold = []
    splash.classList.remove('zsu-on')
    if (rebuilt) splash.remove()
    rebuilt = false
    m.mounted = ''
    m.shown = ''
  }
  /** The first opening: the splash is left to fade as it is, and later put up again if the daemon is lost. */
  m.forget = () => {
    m.ui?.mirror(null)
    m.mounted = ''
    m.shown = ''
  }
  const asOverlay = () => {
    m.overlay = el(win.document, 'div', { id: 'zgate' }, m.ui.panel)
    m.overlay.addEventListener('keydown', (e) => e.stopPropagation()) // the app's shortcuts and composer listen on the window: typing here is not for them
    m.overlay.setAttribute('role', 'dialog')
    m.overlay.setAttribute('aria-label', 'Zod lost its daemon')
    for (const n of Array.from(win.document.body.children))
      if (n !== m.overlay && 'inert' in n) {
        m.hold.push([n, n.inert])
        n.inert = true
      }
    win.document.body.append(m.overlay)
  }
  m.mount = (where) => {
    if (m.mounted === where) return
    m.unmount()
    style()
    if (!m.ui) {
      m.ui = makePanel()
      m.themed = !!win.document.documentElement.style.getPropertyValue('--zp') // the app saved its colours: the panel wears them
      // the app's shortcuts and composer listen on the window and take keys (some they swallow): typing in the panel, in the splash or over the app, is not for them
      m.ui.panel.addEventListener('keydown', (e) => e.stopPropagation())
    }
    if (where === 'splash' && !splash.isConnected) {
      // the app is open and the daemon was lost: the same splash comes back (its first look, kept when the page loaded), not a separate screen
      const z = win.document.createElement('div')
      z.id = 'zboot'
      z.innerHTML = win.__zbootHTML || ''
      win.document.body.append(z)
      try {
        win.__zboot?.(z)
      } catch {}
      splash = z
      rebuilt = true
    }
    if (where === 'splash') {
      splash.querySelector('.zm')?.append(m.ui.panel)
      splash.classList.add('zsu-on')
      if (m.themed) splash.dataset.t = '1'
      m.ui.mirror(splash.querySelector('#zst'))
    } else asOverlay()
    m.mounted = where
  }
  return m
}

/** Milliseconds to the next look: quick while the panel is up (slower after a while), calm while the app is open, slower still with the tab hidden. */
const delayOf = (waiting, tries, hidden) => (waiting ? (tries < 15 ? 2000 : 5000) : hidden ? 15000 : NEXT_MS)

/**
 * Starts the gate. Returns a stop function, or null when the page does not wait for the daemon. Never throws.
 * While something is missing the panel is in the splash (first load) or over the app (the daemon was lost later); with all in place nothing shows.
 */
export function startSplashGate(win = window) {
  try {
    const splash = win.document.getElementById('zboot')
    if (!splash || !shouldGate(win)) return null
    let lastJ = null // the daemon's last answer
    let wornLook = '' // the colours the splash wears now
    if (!hasColours(win)) showLook(win, lookNow(null, win)) // never run here: the app's own default (dark)
    /** The splash wears the colours of the look the daemon says is in use (the app's own colours for it). */
    const wear = (j) => {
      const l = lookNow(j, win)
      const k = `${l.theme}|${l.colour}`
      if (!j?.models?.look || k === wornLook) return
      wornLook = k
      showLook(win, l)
    }
    win.__zgate = 1 // the frame loop keeps the splash up while this is set
    const env = detectEnv()
    let noExt = false
    try {
      noExt = win.localStorage.getItem(NOEXT_KEY) === '1'
    } catch {}
    /** @type {Record<string, boolean>} */
    let skipped = {}
    try {
      skipped = JSON.parse(win.localStorage.getItem(SKIP_KEY) || '{}') || {}
    } catch {}
    let appVersion = '' // this page's own version, shown at the foot of the setup screen
    void win
      .fetch('/api/updater/status')
      .then((r) => r.json())
      .then((j) => {
        appVersion = String(j?.current || '')
      })
      .catch(() => {})
    let stopped = false
    let timer = 0
    let tries = 0
    let open = false // the app has been let in
    let bad = 0 // answers in a row that say the daemon is gone
    let lastGood = null
    let extSince = 0
    let stopStream = () => {}
    const say = (kind, detail = {}) => {
      try {
        win.dispatchEvent(new win.CustomEvent('zod:daemon', { detail: { kind, ...detail } }))
      } catch {}
    }
    const report = createReporter(say)
    const mounter = createMounter(win, splash, () => buildPanel(win, actions))
    const actions = createActions(
      win,
      () => mounter.ui,
      () => look(),
      (id) => {
        skipped = { ...skipped, [id]: true }
        if (id === 'extension') noExt = true
        try {
          win.localStorage.setItem(SKIP_KEY, JSON.stringify(skipped))
          if (id === 'extension') win.localStorage.setItem(NOEXT_KEY, '1')
        } catch {}
      },
      () => lastJ,
    )

    const letIn = () => {
      if (!open) {
        open = true
        win.__zgate = 0
        mounter.forget() // the splash fades away as it is (its setup rows stay: no other screen shows through as it goes)
        say('ready')
      } else if (mounter.mounted) {
        mounter.unmount()
        say('back')
      }
    }
    let holdUntil = 0 // the first look shows every check one by one; the app opens after the last
    let showed = false
    let waitKey = null // the key press the first opening waits for, once every check has been shown
    let go = false
    const draw = (v, j, animate = false) => {
      mounter.mount('splash')
      const { ui } = mounter
      const key = `${v.phase}|${j?.version || ''}|${j?.extension?.connected}|${v.canSkipExt}|${j?.remote || ''}|${j?.password}|${j?.hub}|${j?.models?.chat?.ready}|${j?.models?.chat?.name}|${j?.models?.decision?.name}|${JSON.stringify(lookNow(j, win))}`
      if (key !== mounter.shown) {
        mounter.shown = key
        const first = animate && !showed && v.phase !== 'checking'
        const ms = ui.show(v, first)
        if (first) holdUntil = Date.now() + ms + 500
        if (v.phase !== 'checking') showed = true
      }
      ui.footer([appVersion && `Zod ${appVersion}`, j?.version && `daemon ${j.version}`].filter(Boolean).join(' · '))
      if (!ui.said() || /^(Looking|Waiting)/.test(ui.said())) ui.say(WAITING[v.phase] || '')
    }
    /** The answer is not "ready": take in another tab's pairing, or show the panel (once the app is open, only a lost daemon or pairing brings it back). */
    function notReady(j, v, waited) {
      if (adoptable(j, win.localStorage.getItem(SECRETS_KEY)) && !win.sessionStorage.getItem(ADOPT_KEY)) {
        win.sessionStorage.setItem(ADOPT_KEY, '1')
        win.location.reload() // another tab of this browser paired: a fresh start uses its access
        return
      }
      extSince = 0
      if (open && v.phase === 'setup') {
        bad = 0 // a dropped extension is reported, not enforced
        report(j)
        letIn()
      } else if (!open || ++bad >= LOST_AFTER) {
        if (open) say('lost', { was: lastGood?.version || '' })
        draw(gateView(j, { env, noExt, skipped, lost: open, waited, look: lookNow(j, win) }), j, !open)
      }
    }
    /** All in place on the first look: show each check once, one by one, then wait for a key (or a click) before the app opens. True while it waits. */
    function holdFirst(v, j) {
      if (open) return false
      if (!showed && v.steps.length) draw(v, j, true)
      else if (showed) draw(v, j)
      if (Date.now() < holdUntil) {
        clearTimeout(timer)
        timer = Number(setTimeout(look, holdUntil - Date.now() + 20))
        return true
      }
      if (go) return false
      if (!waitKey) {
        const enter = () => {
          go = true
          void look()
        }
        // a click on the button, or Enter when nothing that takes the keys has the focus: never a click on anything else (those are for the setup)
        waitKey = (e) => {
          const t = e.target
          if (e.key === 'Enter' && !(t && /^(INPUT|TEXTAREA|BUTTON|SELECT)$/.test(t.tagName))) enter()
        }
        win.addEventListener('keydown', waitKey)
        mounter.ui?.say('Everything is in place.')
        mounter.ui?.offerGo(enter)
      }
      clearTimeout(timer)
      timer = Number(setTimeout(look, 3000)) // (still watching the daemon while it waits)
      return true
    }
    async function look() {
      if (stopped) return
      const j = await askDaemon(win)
      if (stopped) return
      lastJ = j
      wear(j)
      const waited = extSince ? Date.now() - extSince : 0
      const v = gateView(j, { env, noExt, skipped, lost: open, waited, look: lookNow(j, win) })
      if (v.phase === 'ready') {
        bad = 0
        lastGood = j
        report(j)
        if (holdFirst(v, j)) return
        letIn()
      } else notReady(j, v, waited)
      clearTimeout(timer)
      timer = Number(setTimeout(look, delayOf(!open || !!mounter.mounted, ++tries, win.document.hidden)))
    }
    const onStorage = (e) => {
      if (e.key === SECRETS_KEY) void look()
    }
    const onVisible = () => {
      if (!win.document.hidden) void look()
    }
    win.addEventListener('storage', onStorage)
    win.document.addEventListener('visibilitychange', onVisible)
    // once the app is open the daemon's own stream tells of a change as it happens; the slow look above is the safety net (and the only way where the stream cannot be read)
    // the hub's storage follows the daemon's: what it says about a file, and "the stream is up" (read the index again), go to the hub (daemon-backed.js)
    const toHub = (name, data) => win.__zodBrowserHub?.daemonEvent?.(name, data)
    stopStream = watchDaemon(win, {
      onOpen: () => toHub('open'),
      onEvent: (name, data) => {
        if (name === 'store' || name === 'status' || name === 'activity') toHub(name, data) // the hub follows the daemon: files, sessions, calls
        if (!open) return
        if (name === 'status') void look()
        else if (name === 'activity') say('activity', { item: data })
      },
      onClose: () => {
        if (open) void look()
      },
    })
    draw(gateView(null, { env }), null) // the checks are listed at once, each spinning: one splash from the first moment
    void look()
    return () => {
      if (stopped) return
      stopped = true
      if (waitKey) win.removeEventListener('keydown', waitKey)
      clearTimeout(timer)
      stopStream()
      win.removeEventListener('storage', onStorage)
      win.document.removeEventListener('visibilitychange', onVisible)
      win.__zgate = 0
      mounter.unmount()
    }
  } catch {
    return null
  }
}
