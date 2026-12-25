// The page side of Zod's offline nervous system. It watches what only the page can see (typing and pointing, whether the tab is shown, the battery, long tasks),
// reads what the page already knows (running chats, routines, a linked model), and lets small learned reflexes look at it: no network, no model, no tool. It keeps
// no timer while the person is away: after a quiet stretch the next look is only set by an event (typing, the tab coming back). The reflexes recommend; here they
// only choose what the composer's resting line says, and what they say is built from real numbers (see messageFor). Everything is removed again on pagehide.
import { createNervousSystem } from '../../runtime/micro/nervous.js'
import { REFLEX_PACKS } from '../../runtime/micro/reflex-packs.js'
import { expand } from '../../runtime/micro/shrink.js'
import { readingFrom, UNIT } from '../../runtime/micro/signals.js'
import { dirty, RUNNING, st } from './appState.js'
import { G } from './shared.js'

const SHOW_MS = 20000 // how long a real message stays as the composer's line
const COOLDOWN_MS = 5 * 60 * 1000 // the same message is not brought up again sooner than this
const AWAY_MS = 5 * 60 * 1000 // no input for this long and the person has been away
const WAKE_DELAY_MS = 400

/** What the page shows of the nervous system; read by the composer and by anyone checking from the console (window.__zodNervous). */
export const local = {
  running: false,
  hint: '',
  hintUntil: 0,
  arousal: 'quiet',
  asleep: false,
  looks: 0,
  loaded: [],
  last: null,
}

export function startNervous() {
  if (local.running || typeof window === 'undefined') return
  const packages = Object.fromEntries(Object.entries(REFLEX_PACKS).map(([k, v]) => [k, expand(v)]))
  const ns = createNervousSystem({ packages })
  const life = new AbortController()
  const s = {
    events: 0,
    lastInputAt: Date.now() - AWAY_MS,
    runStartAt: 0,
    openedAt: Date.now(),
    longMs: 0,
    lastLook: performance.now(),
    timer: /** @type {any} */ (0),
    opened: true,
  }
  const shown = new Map() // message -> when it was last shown
  /** @type {any} */
  let battery = null
  /** @type {any} */
  const nav = navigator
  nav.getBattery?.().then(
    (b) => (battery = b),
    () => {},
  )

  const longTasks =
    typeof PerformanceObserver === 'undefined'
      ? null
      : new PerformanceObserver((list) => {
          for (const e of list.getEntries()) s.longMs += e.duration
        })
  try {
    longTasks?.observe({ entryTypes: ['longtask'] })
  } catch {}

  function say(text, now) {
    if (!text || now - (shown.get(text) || 0) < COOLDOWN_MS) return
    shown.set(text, now)
    local.hint = text
    local.hintUntil = now + SHOW_MS
    dirty()
  }

  function look() {
    clearTimeout(s.timer) // a look called by hand must not leave an earlier timer running
    s.timer = 0
    const now = Date.now()
    const dt = Math.max(1000, performance.now() - s.lastLook)
    s.lastLook = performance.now()
    const away = now - s.lastInputAt > AWAY_MS
    if (s.opened) s.openedAt = now
    const r = readingFrom({
      now,
      events: Math.round((s.events * UNIT) / dt),
      lastInputAt: s.lastInputAt,
      runStartAt: s.runStartAt,
      visible: !document.hidden,
      running: RUNNING.size,
      routines: st.routines || [],
      battery: battery ? battery.level : null,
      longTaskFraction: Math.min(1, s.longMs / dt),
      providers: !!st.settings?.llmApiKey,
      openedAt: s.openedAt,
    })
    if (away) s.runStartAt = 0
    const out = ns.tick(r, { opened: s.opened })
    s.events = 0
    s.longMs = 0
    s.opened = false
    local.looks++
    local.arousal = out.arousal
    local.asleep = out.asleep
    local.last = { at: now, decisions: out.decisions.map((d) => `${d.head}:${d.choice}`) }
    say(ns.status().message, now)
    // a timer only when the reflexes ask for one: asleep means none, until the person does something
    if (out.nextBeatMs !== null) s.timer = setTimeout(look, out.nextBeatMs)
  }

  const poke = () => {
    const now = Date.now()
    if (now - s.lastInputAt > AWAY_MS) s.opened = true // back after being away: the reflexes look at once, as at an opening
    if (!s.runStartAt || now - s.lastInputAt > 3 * UNIT) s.runStartAt = now
    s.lastInputAt = now
    s.events++
    if (local.asleep || s.opened) {
      ns.wake()
      local.asleep = false
      clearTimeout(s.timer)
      s.timer = setTimeout(look, WAKE_DELAY_MS)
    }
  }
  const opts = { passive: true, signal: life.signal }
  for (const ev of ['keydown', 'pointerdown', 'wheel', 'touchstart']) window.addEventListener(ev, poke, opts)
  document.addEventListener('visibilitychange', () => !document.hidden && poke(), { signal: life.signal })
  window.addEventListener(
    'pagehide',
    () => {
      life.abort()
      clearTimeout(s.timer)
      longTasks?.disconnect()
      local.running = false
    },
    { once: true },
  )

  local.running = true
  local.loaded = ns.loaded()
  G.localHints = () => (local.hint && Date.now() < local.hintUntil ? [local.hint] : [])
  Object.assign(window, { __zodNervous: { local, status: () => ns.status(), look } })
  look()
}
