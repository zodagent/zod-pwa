// ── Morph's own life: what he turns into, where he goes, and what he reacts to ────────────────────────────────────────────────────────────────
// He plays by himself: now and then he turns into an emoji and holds it for a few seconds; when the pointer is still, or away,
// he wanders about the screen, visiting buttons. And he reacts to what the app does: working (the agent is busy) he becomes a turning gear, when it
// finishes a party popper, a notification a ringing bell, an error a flickering warning sign, a pop-up opening an emoji for it, and he greets
// the pointer when it comes back. playTick (called each frame by morph.js) answers with the form he should be in and, when he is on his own, where to go.

import { st } from './appState.js'
import { ACC_NAMES } from './morphFace.js'
import { anyEmoji, CHARS, EMOJIS, EYES, MOTIONS, MOUTHS, PALETTE } from './morphForms.js'
import { V } from './shared.js'

const rnd = (a, b) => a + Math.random() * (b - a),
  pick = (xs) => xs[Math.floor(Math.random() * xs.length)],
  ANIMS = ['pulse', 'wiggle', 'float', 'bounce']

// the emojis that mean something to the app: each event has a few, and he picks one (so it is never the same twice)
const SETS = {
  done: ['🎉', '🥳', '🎊', '✨', '🏆', '🙌', '👏', '💪'],
  working: ['⚙️', '🔧', '🛠️', '⏳', '🧠', '🔄', '🏗️', '🔬'],
  warning: ['⚠️', '🚨', '❗', '🔥', '🧯', '😱'],
  notification: ['🔔', '📬', '💌', '📣', '📢', '🛎️'],
  search: ['🔍', '🔎', '🕵️', '👀', '🧭'],
  hello: ['👋', '🤗', '😄', '🙋', '🌞'],
  ok: ['✅', '👍', '😊', '🆗', '💚'],
  agent: ['🧠', '🤖', '🦾', '🪄', '🔮'],
  folder: ['📁', '🗂️', '📂', '🗃️'],
  connector: ['🔌', '🔗', '🧩', '📡'],
  happy: ['🌈', '🎈', '🦄', '🌸', '🌟'],
}
const emoji = (says) => {
    const set = SETS[says]
    if (set) {
      const ch = pick(set),
        known = EMOJIS.find((x) => x.ch === ch.replace('\uFE0F', '') || x.ch === ch)
      return { emoji: true, key: ch, anim: known?.anim || pick(ANIMS), says }
    }
    const e = EMOJIS.find((x) => x.says === says)
    return e ? { emoji: true, key: e.ch, anim: e.anim, says } : null
  },
  // any emoji at all (play)
  wild = () => {
    // a sheet character as it is, a mash-up (any silhouette with any colour, face, accessory and way of moving), or an emoji
    const r = Math.random()
    if (r < 0.35) {
      const c = pick(CHARS)
      return { emoji: false, key: `shape:${c.shape}`, anim: 'none', says: 'char', char: c }
    }
    if (r < 0.75) {
      const c = pick(CHARS),
        mash = {
          ...c,
          color: pick(PALETTE),
          eyes: pick(EYES),
          mouth: pick(MOUTHS),
          acc: Math.random() < 0.15 ? 'none' : pick(ACC_NAMES),
          motion: pick(MOTIONS),
        }
      return { emoji: false, key: `shape:${c.shape}`, anim: 'none', says: 'char', char: mash }
    }
    const e = anyEmoji()
    return { emoji: true, key: e.ch, anim: e.anim, says: e.says }
  }

// the buttons he knows by name turn him into what they do
const BY_ID = {
    nNew: () => emoji('happy'),
    nSearch: () => emoji('search'),
    hbbell: () => emoji('notification'),
    hbfiles: () => emoji('folder'),
    upd: () => emoji('ok'),
    usr: () => emoji('hello'),
  },
  BY_MODAL = {
    settings: () => emoji('working'),
    shortcuts: () => emoji('agent'),
    deck: () => emoji('folder'),
    wallpaper: () => emoji('happy'),
    models: () => emoji('agent'),
    connector: () => emoji('connector'),
  }

const P = {
  form: null, // { emoji, key, anim, says, t0 }
  until: 0,
  next: 0,
  target: null,
  wanderAt: 0,
  was: { busy: false, modal: '', toast: null, notes: 0, view: '', inWin: false },
  held: false, // a form that lasts as long as something goes on (the agent working)
}

function show(f, now, ms) {
  if (!f) return
  P.form = { ...f, t0: now }
  P.until = now + ms
  P.held = ms === Infinity
}

/** What is going on in the app that he reacts to. */
function react(now, inWin) {
  const w = P.was,
    unread = (st.notes || []).filter((n) => n.unread).length,
    modal = st.modal?.type || ''
  if (st.busy && !w.busy) show(emoji('working'), now, Number.POSITIVE_INFINITY)
  else if (!st.busy && w.busy) show(emoji('done'), now, 2800)
  else if (modal && modal !== w.modal) show(BY_MODAL[modal]?.() || wild(), now, 3200)
  else if (st.toast && st.toast !== w.toast) show(emoji(st.toast.kind === 'error' ? 'warning' : 'ok'), now, 2200)
  else if (unread > w.notes) show(emoji('notification'), now, 3000)
  else if (st.view !== w.view && st.view === 'Search') show(emoji('search'), now, 2400)
  else if (inWin && !w.inWin && w.seen) show(emoji('hello'), now, 1800)
  if (P.held && !st.busy) {
    P.held = false
    P.until = 0
  }
  Object.assign(w, { busy: !!st.busy, modal, toast: st.toast, notes: unread, view: st.view, inWin, seen: true })
}

/** Called each frame. `ctx`: { inWin (the pointer is over the page), still (ms the pointer has been still), mx, my }. Returns { form, target }. */
export function playTick(now, ctx) {
  react(now, ctx.inWin)
  if (P.form && now > P.until) {
    P.form = null
    P.next = now + rnd(4500, 8500)
  }
  // on his own he plays: every so often he turns into an emoji
  if (!P.form && now > P.next && (ctx.still > 2500 || !ctx.inWin)) show(wild(), now, rnd(3200, 5200))
  // and when the pointer is still or away he wanders: to a button, or just somewhere
  if (ctx.still > 9000 || !ctx.inWin) {
    if (now > P.wanderAt) {
      P.wanderAt = now + rnd(4000, 8000)
      const small = V.regions.filter((r) => r.w < 90 && r.h < 60 && r.w > 14)
      if (small.length && Math.random() < 0.6) {
        const r = pick(small)
        P.target = [r.x + r.w / 2, r.y + r.h / 2]
        if (!P.form && Math.random() < 0.7) show(BY_ID[r.id]?.() || wild(), now, rnd(2500, 4000))
      } else P.target = [rnd(60, V.W - 60), rnd(80, V.H - 80)]
    }
  } else P.target = null
  return { form: P.form, target: P.target }
}
