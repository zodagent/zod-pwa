// ── The browser bridge: the agent uses your Chrome through the Zod extension ────────────────────────────────────────────────────────────────
// The extension (extension/chrome, loaded unpacked in chrome://extensions) opens a WebSocket to /zod-browser on this computer, signed with a
// pairing token. The agent's browser_* tools send it commands (open a page, read it as text plus a numbered list of what can be clicked,
// click, type, scroll, take a picture) and get the answers back. It works in the browser you already use, with your logins.
// Off until Settings > Browser control is switched on; every action asks first unless Auto is on; reading a page asks nothing.

import { randomBytes } from 'node:crypto'
import { defineTool, Type } from '../../engine/define.js'
import { clip } from '../../shared/text/clip.js'
import { secretPath } from '../core/data-root.js'
import { readText, writeAtomic } from '../core/files.js'
import { appSettings } from '../core/settings.js'
import { agentField, helloOf, welcome } from './browser-agents.js'
import { makeRelay, profilesTool, withProfile } from './browser-profiles.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
export const enabled = () => !!appSettings().browserControl
// One browser, one pairing token for the whole computer: it lives in the secrets folder, and the agent uses the connected
// extension (the Browser control switch and the approvals decide).
const tokenFile = () => secretPath('browserToken.txt')
export const token = () => {
  let t = (readText(tokenFile()) || '').trim()
  if (!t) {
    t = randomBytes(16).toString('hex')
    writeAtomic(tokenFile(), `${t}\n`, 0o600)
  }
  return t
}
export const newToken = () => {
  writeAtomic(tokenFile(), `${randomBytes(16).toString('hex')}\n`, 0o600)
  drop()
  return token()
}

const clients = new Set() // each { ws, hello }
let seq = 0
const waiting = new Map() // id -> { resolve, reject, timer }

export const connected = () => [...clients].filter((c) => c.hello).length > 0
export const status = () => ({
  enabled: enabled(),
  connected: connected(),
  browsers: [...clients].filter((c) => c.hello).map((c) => c.hello),
})
export function attach(ws) {
  clients.add({ ws, hello: null })
}
function drop() {
  for (const c of clients) {
    try {
      c.ws.close()
    } catch {
      /* gone */
    }
  }
  clients.clear()
}
export function detach(ws) {
  for (const c of clients) if (c.ws === ws) clients.delete(c)
  for (const [id, w] of waiting)
    if (!connected()) {
      clearTimeout(w.timer)
      w.reject(new Error('the browser extension disconnected'))
      waiting.delete(id)
    }
}
export function onMessage(ws, data) {
  let m
  try {
    m = JSON.parse(String(data))
  } catch {
    return
  }
  const c = [...clients].find((x) => x.ws === ws)
  if (!c) return
  if (m.type === 'hello') {
    c.hello = helloOf(m)
    ws.send(welcome(c)) // carries the extension version this app has: an older extension reloads itself, and the person is told if it does not
    return
  }
  if (m.type === 'ping') {
    ws.send(JSON.stringify({ type: 'pong' }))
    return
  }
  const w = waiting.get(m.id)
  if (!w) return
  clearTimeout(w.timer)
  waiting.delete(m.id)
  if (m.ok) w.resolve(m.result)
  else w.reject(new Error(m.error || 'the browser could not do that'))
}

const NOT_PAIRED =
  'the Zod browser extension is not connected. Install it in Chrome (chrome://extensions > Load unpacked > the extension/chrome folder of Zod), open its popup and paste the pairing token from Zod'
// one command to the extension, and its answer
export function call(cmd, args = {}, timeoutMs = 30000) {
  if (!enabled())
    return Promise.reject(
      new Error("Browser control is off: turn it on in the chat's side panel (Environment > Browser) or in Settings"),
    )
  return relay(cmd, args, timeoutMs)
}
const relay = makeRelay({ clients, waiting, next: () => ++seq, agentField, notPaired: NOT_PAIRED })
const T = Type.Optional(
  Type.Number({ description: 'the tab id from browser_tabs; default: the tab you are working in' }),
)
const run = (cmd, args, ms) =>
  call(cmd, args, ms).then(
    (r) => text(r),
    (e) => text({ error: e.message }, true),
  )
export const browserTools = () =>
  withProfile([
    defineTool({
      name: 'browser_status',
      replay: 'safe',
      description: 'Whether browser control is on and the Chrome extension is connected.',
      parameters: Type.Object({}),
      async execute() {
        const st = status()
        return text({
          ...st,
          hint: st.connected ? '' : 'Install the Zod extension in Chrome and pair it (see the Environment card).',
        })
      },
    }),
    profilesTool(clients, text),
    defineTool({
      name: 'browser_tabs',
      replay: 'safe',
      description:
        "The tabs open in the person's browser (in every connected Chrome profile when no browser is given, each marked with its profile): id, title, address, which is active.",
      parameters: Type.Object({}),
      async execute() {
        return run('tabs')
      },
    }),
    defineTool({
      name: 'browser_open',
      description: 'Open an address in a new tab and work in it. Returns its tab id.',
      parameters: Type.Object({ url: Type.String() }),
      async execute({ url }) {
        return run('open', { url }, 45000)
      },
    }),
    defineTool({
      name: 'browser_navigate',
      description: 'Go to an address in a tab (or back, forward, reload with action).',
      parameters: Type.Object({
        url: Type.Optional(Type.String()),
        action: Type.Optional(Type.String({ description: 'back, forward or reload' })),
        tabId: T,
      }),
      async execute(a) {
        return run('navigate', a, 45000)
      },
    }),
    defineTool({
      name: 'browser_snapshot',
      replay: 'safe',
      description:
        'Read the page: its text, and a numbered list of what can be clicked or typed into (use those numbers as ref), each with its name (its label), its state (checked, disabled, expanded, value, options), its place on the page (at: [x, y]), what is on screen first, a dialog if one is open, same-origin frames included, and where the page is scrolled. Do this before acting. Every action (click, type, fill, select, press, scroll, navigate) already returns a short `after` snapshot of what is on screen then, so snapshot again only when you need the whole page.',
      parameters: Type.Object({
        tabId: T,
        maxText: Type.Optional(Type.Number({ description: 'characters of page text, default 12000' })),
        maxElements: Type.Optional(Type.Number({ description: 'how many elements to list, default 250' })),
      }),
      async execute(a) {
        return run('snapshot', a)
      },
    }),
    defineTool({
      name: 'browser_find',
      replay: 'safe',
      description:
        'Find text on the page (visible text, labels, placeholders) and get a ref for what holds it, so you can click or type without reading the whole page. Use it on long pages and for a button or field you know by name.',
      parameters: Type.Object({ query: Type.String(), limit: Type.Optional(Type.Number()), tabId: T }),
      async execute(a) {
        return run('find', a)
      },
    }),
    defineTool({
      name: 'browser_wait_for',
      replay: 'safe',
      description:
        'Wait until the page shows something: text (appears), textGone (disappears), selector (a CSS selector exists) or url (the address contains it), up to seconds (default 10, at most 20). Use it after a click that loads something instead of guessing a delay. It fails with what the page says now if the wait runs out.',
      parameters: Type.Object({
        text: Type.Optional(Type.String()),
        textGone: Type.Optional(Type.String()),
        selector: Type.Optional(Type.String()),
        url: Type.Optional(Type.String()),
        seconds: Type.Optional(Type.Number()),
        tabId: T,
      }),
      async execute(a) {
        return run('waitfor', a, Math.min(25, (a.seconds || 10) + 5) * 1000)
      },
    }),
    defineTool({
      name: 'browser_hover',
      description:
        'Move the pointer over an element by its ref (to open a hover menu or tooltip). Returns what the page looks like then.',
      parameters: Type.Object({ ref: Type.Number(), tabId: T }),
      async execute(a) {
        return run('hover', a)
      },
    }),
    defineTool({
      name: 'browser_fill',
      description:
        'Fill several form fields in one call: fields is a list of { ref, value } (types into a field or chooses a dropdown option) or { ref, checked } (ticks or unticks a box). Each field reports whether it worked. Faster and less error-prone than one browser_type per field.',
      parameters: Type.Object({
        fields: Type.Array(
          Type.Object({
            ref: Type.Number(),
            value: Type.Optional(Type.String()),
            checked: Type.Optional(Type.Boolean()),
          }),
        ),
        tabId: T,
      }),
      async execute(a) {
        return run('fill', a)
      },
    }),
    defineTool({
      name: 'browser_eval',
      description:
        "Run JavaScript inside the page and get back what it returns (as data): read values the text does not show, call the page's own functions, extract a table as JSON. Write the body of an async function and `return` the result. It runs as the person, in their logged-in page, so it asks first. Some pages block it with their security policy.",
      parameters: Type.Object({ code: Type.String(), tabId: T }),
      async execute(a) {
        return run('eval', a, 30000)
      },
    }),
    defineTool({
      name: 'browser_activate',
      description: 'Bring a tab to the front (and make it the one you work in).',
      parameters: Type.Object({ tabId: Type.Number() }),
      async execute(a) {
        return run('activate', a)
      },
    }),
    defineTool({
      name: 'browser_screenshot',
      replay: 'safe',
      description:
        'A picture of the tab as it looks now (it comes to the front first): the whole browser window, drawn the way a desktop screenshot of the screen shows it (the page inside the tab strip and toolbar, on a margin). Use it to see a layout, a chart or a picture; to act, the refs from browser_snapshot are more exact. A point on the picture is clicked with browser_click { x, y, picture: true }.',
      parameters: Type.Object({ tabId: T }),
      async execute(a) {
        try {
          const r = await call('screenshot', a, 45000)
          return {
            output: [
              {
                type: 'text',
                text:
                  'The page ' +
                  (r.url || '') +
                  (r.viewport
                    ? ' (the window is ' +
                      r.viewport.width +
                      ' x ' +
                      r.viewport.height +
                      '; the picture is ' +
                      (r.pictureScale || 1) +
                      'x that' +
                      (r.scroll ? `; scrolled to ${r.scroll.y} of ${r.scroll.of}` : '') +
                      ')'
                    : '') +
                  ':',
              },
              { type: 'image', data: r.data, mimeType: r.mimeType || 'image/jpeg' },
            ],
            isError: false,
          }
        } catch (e) {
          return text({ error: e.message }, true)
        }
      },
    }),
    defineTool({
      name: 'browser_click',
      description:
        'Click an element by its ref from browser_snapshot or browser_find, or at a point: x, y as `at` gives them in the snapshot (page coordinates), or pixels of the last browser_screenshot with picture: true. button: left (default), right or middle; double for a double click. If something covers the element (a dialog, a cookie banner) it says so instead of clicking the wrong thing; force: true clicks anyway. A link that opens a new tab is followed: the new tab becomes the one you work in. Returns what the page looks like after. label: what you are clicking, in a few words, for the person who approves it.',
      parameters: Type.Object({
        ref: Type.Optional(Type.Number()),
        x: Type.Optional(Type.Number()),
        y: Type.Optional(Type.Number()),
        picture: Type.Optional(Type.Boolean()),
        button: Type.Optional(Type.String()),
        double: Type.Optional(Type.Boolean()),
        force: Type.Optional(Type.Boolean()),
        label: Type.Optional(Type.String()),
        tabId: T,
      }),
      async execute(a) {
        return run('click', a)
      },
    }),
    defineTool({
      name: 'browser_type',
      description:
        'Type into a field by its ref, the way a keyboard does (the page sees real input events). clear (the default) replaces what is there, clear false adds to the end; submit presses Enter afterwards (a form is sent once, never twice). The result says what the field holds now: read it, a page may format or limit what was typed. label: what the field is, for the person who approves it. With no ref (a page drawn on a canvas has no fields) it types into whatever has the focus, key by key, adding at the cursor: click the box first.',
      parameters: Type.Object({
        ref: Type.Optional(Type.Number()),
        text: Type.String(),
        clear: Type.Optional(Type.Boolean()),
        submit: Type.Optional(Type.Boolean()),
        label: Type.Optional(Type.String()),
        tabId: T,
      }),
      async execute(a) {
        return run('type', a)
      },
    }),
    defineTool({
      name: 'browser_select',
      description: 'Choose an option in a dropdown by its ref, by value or visible text.',
      parameters: Type.Object({ ref: Type.Number(), value: Type.String(), tabId: T }),
      async execute(a) {
        return run('select', a)
      },
    }),
    defineTool({
      name: 'browser_press',
      description:
        'Press a key or a combination (Enter, Escape, Tab, ArrowDown, PageDown, Backspace, a letter, Space or " ", Control+a, Shift+Tab, Meta+Enter) where the focus is. When the page does not handle the key itself, it does what it does in a browser: Enter sends the form or presses the focused button, Tab moves on, Backspace and letters edit the focused field.',
      parameters: Type.Object({ key: Type.String(), tabId: T }),
      async execute(a) {
        return run('press', a)
      },
    }),
    defineTool({
      name: 'browser_scroll',
      description:
        'Scroll the page: direction up or down (or top, bottom), amount in screens (default 1); or direction "to" with a ref to bring that element into view. When the page itself does not scroll (an app with its own scrolling panel), the biggest scrolling box on screen is scrolled and named.',
      parameters: Type.Object({
        direction: Type.String(),
        amount: Type.Optional(Type.Number()),
        ref: Type.Optional(Type.Number()),
        tabId: T,
      }),
      async execute(a) {
        return run('scroll', a)
      },
    }),
    defineTool({
      name: 'browser_wait',
      replay: 'safe',
      description:
        'Wait up to 10 seconds for a page to settle, then say what is on screen. Prefer browser_wait_for when you know what should appear.',
      parameters: Type.Object({ seconds: Type.Number(), tabId: T }),
      async execute(a) {
        return run('wait', a, 15000)
      },
    }),
    defineTool({
      name: 'browser_close_tab',
      description: 'Close a tab.',
      parameters: Type.Object({ tabId: Type.Number() }),
      async execute(a) {
        return run('close', a)
      },
    }),
    // ── Chrome itself: what the browser keeps and how it is arranged (the extension's chromeOp) ──
    defineTool({
      name: 'browser_tab_actions',
      description:
        'Manage one tab: op pin, unpin, mute, unmute, duplicate, reload, discard (free its memory), move (index, optional windowId) or zoom (zoom: 1 is normal). tabId from browser_tabs.',
      parameters: Type.Object({
        op: Type.String(),
        tabId: Type.Number(),
        index: Type.Optional(Type.Number()),
        windowId: Type.Optional(Type.Number()),
        zoom: Type.Optional(Type.Number()),
      }),
      async execute(a) {
        return run('tabop', a)
      },
    }),
    defineTool({
      name: 'browser_windows',
      description:
        "The browser's windows: op list (every window, its size and tab count), create (optional url, state), focus, state (windowId, state: normal, minimized, maximized or fullscreen), resize (windowId, width, height, left, top) or close (windowId).",
      parameters: Type.Object({
        op: Type.String(),
        windowId: Type.Optional(Type.Number()),
        url: Type.Optional(Type.String()),
        state: Type.Optional(Type.String()),
        width: Type.Optional(Type.Number()),
        height: Type.Optional(Type.Number()),
        left: Type.Optional(Type.Number()),
        top: Type.Optional(Type.Number()),
      }),
      async execute(a) {
        return run('windows', a)
      },
    }),
    defineTool({
      name: 'browser_tab_groups',
      description:
        "Chrome's tab groups: op list (groups with their tabs), add (tabIds to put in a group; with groupId to join one; optional title and color: grey, blue, red, yellow, green, pink, purple, cyan, orange), update (groupId, title, color, collapsed) or ungroup (tabIds). Use it to tidy many tabs by topic.",
      parameters: Type.Object({
        op: Type.String(),
        tabIds: Type.Optional(Type.Array(Type.Number())),
        groupId: Type.Optional(Type.Number()),
        title: Type.Optional(Type.String()),
        color: Type.Optional(Type.String()),
        collapsed: Type.Optional(Type.Boolean()),
      }),
      async execute(a) {
        return run('groups', a)
      },
    }),
    defineTool({
      name: 'browser_bookmarks',
      description:
        "The person's bookmarks: op search (q), recent, tree (depth), add (url, title, optional parentId folder id), update (id, title, url) or remove (id; a folder goes with what is in it).",
      parameters: Type.Object({
        op: Type.String(),
        q: Type.Optional(Type.String()),
        id: Type.Optional(Type.String()),
        url: Type.Optional(Type.String()),
        title: Type.Optional(Type.String()),
        parentId: Type.Optional(Type.String()),
        depth: Type.Optional(Type.Number()),
        limit: Type.Optional(Type.Number()),
      }),
      async execute(a) {
        return run('bookmarks', a)
      },
    }),
    defineTool({
      name: 'browser_history',
      description:
        "The browser's history: op search (q words; days back, default 7; limit) lists pages visited with their visit counts, or delete (url) removes one address from it.",
      parameters: Type.Object({
        op: Type.String(),
        q: Type.Optional(Type.String()),
        days: Type.Optional(Type.Number()),
        limit: Type.Optional(Type.Number()),
        url: Type.Optional(Type.String()),
      }),
      async execute(a) {
        return run('history', a)
      },
    }),
    defineTool({
      name: 'browser_downloads',
      description:
        "The browser's downloads: op list (q filters; the newest first), start (url, optional filename), cancel, pause, resume, show (open its folder) or open (id).",
      parameters: Type.Object({
        op: Type.String(),
        id: Type.Optional(Type.Number()),
        url: Type.Optional(Type.String()),
        filename: Type.Optional(Type.String()),
        q: Type.Optional(Type.String()),
        limit: Type.Optional(Type.Number()),
      }),
      async execute(a) {
        return run('downloads', a)
      },
    }),
    defineTool({
      name: 'browser_recently_closed',
      description:
        'Tabs and windows the person closed lately: op list, or restore (sessionId from the list) to bring one back.',
      parameters: Type.Object({
        op: Type.String(),
        sessionId: Type.Optional(Type.String()),
        limit: Type.Optional(Type.Number()),
      }),
      async execute(a) {
        return run('recent', a)
      },
    }),
  ])
export const BROWSER_LABEL = {
  browser_tab_actions: 'Manage a tab',
  browser_windows: 'Browser windows',
  browser_tab_groups: 'Tab groups',
  browser_bookmarks: 'Bookmarks',
  browser_history: 'Browser history',
  browser_downloads: 'Downloads',
  browser_recently_closed: 'Recently closed',
  browser_status: 'Browser status',
  browser_tabs: 'List browser tabs',
  browser_open: 'Open a page',
  browser_navigate: 'Go to a page',
  browser_snapshot: 'Read the page',
  browser_screenshot: 'Look at the page',
  browser_click: 'Click',
  browser_type: 'Type in the page',
  browser_select: 'Choose an option',
  browser_press: 'Press a key',
  browser_scroll: 'Scroll',
  browser_wait: 'Wait',
  browser_close_tab: 'Close a tab',
  browser_find: 'Find on the page',
  browser_wait_for: 'Wait for the page',
  browser_hover: 'Hover',
  browser_fill: 'Fill the form',
  browser_eval: 'Run code in the page',
  browser_activate: 'Switch tab',
}
const ACTS = new Set([
  'browser_open',
  'browser_navigate',
  'browser_click',
  'browser_type',
  'browser_select',
  'browser_press',
  'browser_close_tab',
  'browser_fill',
  'browser_eval',
])
const named = (args) => (args.label ? ` "${clip(String(args.label).replace(/"/g, ''), 50)}"` : '')
// what changes something in Chrome itself asks first; looking (list, search, tree, recent) does not
const CHROME_READS = new Set(['list', 'search', 'tree', 'recent'])
const CHROME_TOOLS = {
  browser_tab_actions: 'a tab',
  browser_windows: 'a window',
  browser_tab_groups: 'tab groups',
  browser_bookmarks: 'your bookmarks',
  browser_history: 'your history',
  browser_downloads: 'downloads',
  browser_recently_closed: 'your recently closed tabs',
}
export const browserApproval = (name, args = {}) =>
  CHROME_TOOLS[name]
    ? CHROME_READS.has(String(args.op || 'list'))
      ? ''
      : 'Browser: ' +
        String(args.op) +
        ' ' +
        CHROME_TOOLS[name] +
        (args.url ? ` (${clip(args.url, 80)})` : args.title ? ` (${clip(args.title, 60)})` : '')
    : !ACTS.has(name)
      ? ''
      : name === 'browser_open'
        ? `Open ${clip(args.url, 100)} in your browser`
        : name === 'browser_navigate'
          ? args.url
            ? `Go to ${clip(args.url, 100)}`
            : `Go ${args.action || 'back'} in your browser`
          : name === 'browser_click'
            ? (args.double ? 'Double-click ' : args.button === 'right' ? 'Right-click ' : 'Click ') +
              (args.ref != null
                ? `item ${args.ref}${named(args)}`
                : `${(args.label ? `${named(args).trim()} at ` : 'at ') + Math.round(args.x)}, ${Math.round(args.y)}`) +
              ' on the page'
            : name === 'browser_type'
              ? 'Type "' +
                clip(args.text, 60) +
                '" into ' +
                (args.label ? `the field${named(args)}` : 'the page') +
                (args.submit ? ' and press Enter' : '')
              : name === 'browser_fill'
                ? 'Fill in ' +
                  (args.fields || []).length +
                  ' field(s) on the page' +
                  ((args.fields || []).some((f) => f && f.value != null)
                    ? ': ' +
                      clip(
                        (args.fields || [])
                          .filter((f) => f && f.value != null)
                          .map((f) => String(f.value))
                          .join(', '),
                        80,
                      )
                    : '')
                : name === 'browser_eval'
                  ? `Run code in your browser page: ${clip(args.code, 120)}`
                  : name === 'browser_select'
                    ? `Choose "${clip(args.value, 40)}" on the page`
                    : name === 'browser_press'
                      ? `Press ${clip(args.key, 20)} in the page`
                      : `Close the tab ${args.tabId}`
export const browserActivity = (name, args = {}) =>
  ({
    browser_tab_actions: 'Managing a tab',
    browser_windows: 'Looking at your windows',
    browser_tab_groups: 'Grouping tabs',
    browser_bookmarks: 'Using your bookmarks',
    browser_history: 'Looking through your history',
    browser_downloads: 'Looking at your downloads',
    browser_recently_closed: 'Checking recently closed tabs',
    browser_tabs: 'Looking at your tabs',
    browser_open: `Opening ${clip(args.url, 60)}`,
    browser_navigate: args.url ? `Going to ${clip(args.url, 60)}` : 'Navigating',
    browser_snapshot: 'Reading the page',
    browser_screenshot: 'Looking at the page',
    browser_click: 'Clicking',
    browser_type: `Typing "${clip(args.text, 30)}"`,
    browser_select: 'Choosing an option',
    browser_press: `Pressing ${clip(args.key, 20)}`,
    browser_scroll: `Scrolling ${clip(args.direction, 10)}`,
    browser_wait: 'Waiting',
    browser_find: `Looking for "${clip(args.query, 30)}"`,
    browser_wait_for: 'Waiting for the page',
    browser_hover: 'Hovering',
    browser_fill: 'Filling the form',
    browser_eval: 'Running code in the page',
    browser_activate: 'Switching tab',
  })[name] || ''
export const browserPreamble = () =>
  enabled()
    ? 'Browser control is ON' +
      (connected()
        ? ' and the Chrome extension is connected'
        : ' but the Chrome extension is NOT connected (browser_status says how to pair it)') +
      ": you can use the person's own browser, logged in as they are, from a routine: zod.browser.tabs, open, navigate, snapshot, find, wait_for, fill, click, type, press, eval … Do not click through a job one call at a time. Write the WHOLE job as one script and run it with routine_run: open every page, wait_for what you need instead of guessing a delay, read each page with zod.browser.eval (return the fields you want as an object) or snapshot/find, act by the numbered ref (never by coordinates; a ref is stale once the page changes, so snapshot again), check after each action that the page did what you meant (if (!after.text.includes('…')) …), loop over the list, and return ONE small result: a table, not pages. Reading a public page needs no browser: zod.web.fetch_many({ urls }) reads many at once, so use the browser only for pages that need the person's login or scripts. Run it, look at what came back, and if something is missing or wrong, change the script and run it again. Give label on clicks and typing so the Allow card says what it is. " +
      (appSettings().yolo
        ? 'Auto mode is on: do the steps that cannot be undone (sending, posting, paying, deleting) yourself when the request is for them, but only after you have read every value back from the page and found it right, and then check that it went through. '
        : 'Before a step that cannot be undone (paying, sending, posting, deleting), say what you are about to do and wait for the person, as the rules say. ') +
      'Typing replaces the field (clear false adds to it). Copy and paste do nothing in a page, so do not rely on the clipboard: read text with browser_snapshot or browser_find and type it with browser_type (any length). If a page refuses browser_eval, use clicks, typing and keys; for a slider use its own keys or drag, then read the value it shows. With several tabs, call zod.browser.tabs first and work in the right one by tabId; an id can change when a page replaces its tab. When you fill and submit something (a form, message, post, order): fill every field completely, read the values back, submit, then check the page confirms it; never submit it empty or partial, and never guess who or what it is addressed to: take it from the page or the person. If a step fails twice, take another route rather than the same one. For simple reading use web_fetch instead.'
    : ''
