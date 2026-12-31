// ── The chat deck: your chats as a stack of cards in depth ────────────────────────────────────────────────────────────────────────────────
// Ctrl Shift H (or "Flip through chats" in the search box): the chat you are in comes to the front and the older ones stand beside it, turned and
// receding. Arrow keys, the wheel or a click flip through them; Enter (or a click on the front card) opens one.
// A card says what was asked last, what Zod answered, the folder, how long ago, and whether the chat works now or waits for the person.
// Each card is drawn flat like everything else, then lifted into its own 3D group (turned about its middle and pushed back along z).
import * as THREE from 'three'
import { MODALS } from './appCatalog.js'
import { dirty, H_, msgsOf, projById, projOfConv, RUNNING, select, st } from './appState.js'
import { chatState } from './chatDot.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { ago } from './pageWidgets.js'
import { anim, DS, LAYERS } from './renderCore.js'
import { G, V } from './shared.js'
import { wrap } from './uiControls.js'

const CH = 300 // a card's height; its width follows the window (see cardW)
const cardW = () => Math.min(440, V.W - 48)

const deck = { pos: 0, to: 0, ids: [] }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

/** The chats, the one you are in first. */
function chats() {
  const all = V.convs.slice(),
    cur = all.findIndex((c) => c.id === st.sel)
  return cur > 0 ? [all[cur], ...all.slice(0, cur), ...all.slice(cur + 1)] : all
}

/** What a card says in place of the time when the chat wants attention (the states of the sidebar's dot). */
const NOW = { wait: 'Needs you', work: 'Working now', bad: 'Failed', warn: 'Look at this', done: 'New answer' }

/** What was said, as plain words: no code blocks, no markdown signs. */
const plain = (t) =>
  String(t || '')
    .slice(0, 6000)
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#+|>|[-*]|\|)\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** What a card tells about a chat: the last thing asked, the last thing answered, how many messages, and whether it works now or waits for the person. */
function about(c) {
  const list = msgsOf(c.id) || [],
    last = (r) => plain([...list].reverse().find((m) => m?.r === r && plain(m.t))?.t),
    n = list.length,
    state = chatState(c.id, st.notes, RUNNING),
    folder = projById(projOfConv(c))?.name
  return {
    asked: last('u'),
    said: last('a'),
    facts: [folder || 'No folder', n === 1 ? '1 message' : `${n} messages`].join('  ·  '),
    now: NOW[state] || '',
  }
}

function openDeck() {
  deck.pos = deck.to = 0
  st.menu = null
  st.modal = { type: 'deck' }
  dirty()
}

function flip(d) {
  const n = deck.ids.length
  if (!n) return
  deck.to = clamp(Math.round(deck.to) + d, 0, n - 1)
  dirty()
}

G.openDeck = openDeck
G.deckKey = (k) => {
  if (k === 'ArrowLeft' || k === 'ArrowUp') flip(-1)
  else if (k === 'ArrowRight' || k === 'ArrowDown') flip(1)
  else if (k === 'Enter' && deck.ids[Math.round(deck.to)]) select(deck.ids[Math.round(deck.to)])
  else return false
  return true
}
G.deckWheel = (d) => {
  if (Math.abs(d) < 4) return
  deck.to = clamp(deck.to + (d > 0 ? 0.5 : -0.5) * Math.min(2, Math.abs(d) / 60), 0, Math.max(0, deck.ids.length - 1))
  dirty()
}

/** `s` cut to `max` lines of width w, with "…" when there was more. */
function lines(s, w, size, max) {
  const all = wrap(s, w, size)
  if (all.length <= max) return all
  const out = all.slice(0, max)
  let t = out[max - 1].trimEnd()
  while (t.length > 1 && mw(`${t}…`, size) > w) t = t.slice(0, -1)
  out[max - 1] = `${t.trimEnd()}…`
  return out
}

/** One card, flat at (x, y): the chat's name and when, its facts, what was asked and what was answered, and at its foot what a press does. */
function face(c, x, y, w, front) {
  const p = about(c),
    L = x + 24,
    R = x + w - 24,
    when = p.now || (c.ts ? ago(c.ts) : '')
  rect(x, y, w, CH, front ? '#272625' : '#222120')
  const title = lines(String(c.title || 'New chat'), R - L - mw(when, 12.5, 500) - 40, 18, 1)[0]
  text(title, L, y + 34, { size: 18, weight: 600, color: front ? DS.accent : '#d3d1cb', raw: 1, nb: 1 })
  text(when, R, y + 35, {
    size: 12.5,
    weight: 500,
    color: p.now ? DS.accent : '#8c8a84',
    align: 'r',
    nb: 1,
  })
  text(p.facts, L, y + 60, { size: 12.5, color: '#8c8a84', nb: 1 })
  let yy = y + 96
  for (const [who, said, max, ink] of /** @type {[string, string, number, string][]} */ ([
    ['You', p.asked, 2, '#a3a19b'],
    ['Zod', p.said, p.asked ? 4 : 6, '#e3e1db'],
  ])) {
    if (!said) continue
    text(who, L, yy, { size: 12.5, weight: 600, color: '#7d7b75', nb: 1 })
    for (const l of lines(said, R - L - 42, 14, max)) {
      text(l, L + 42, yy, { size: 14, color: ink, raw: 1, nb: 1 })
      yy += 21
    }
    yy += 12
  }
  if (!p.asked && !p.said) text('Nothing said yet.', L, yy, { size: 14, color: '#8c8a84', nb: 1 })
  if (front) {
    text('Open', L, y + CH - 25, { size: 13, weight: 600, color: H_('deckfront') ? '#ffffff' : DS.accent, nb: 1 })
    if (c.id === st.sel) text('You are here', R, y + CH - 25, { size: 12.5, color: '#7d7b75', align: 'r', nb: 1 })
  }
}

/** Draw a card, then lift what was drawn into a group that is turned, moved to its place and pushed back. */
function card(c, x, y, w, o, front) {
  const layer = LAYERS[1],
    from = layer.children.length
  face(c, x, y, w, front)
  const group = new THREE.Group(),
    px = x + w / 2,
    py = y + CH / 2
  for (const m of layer.children.splice(from)) {
    m.position.x -= px
    m.position.y += py
    group.add(m)
  }
  group.position.set(px + o.shift, -py, o.z)
  group.rotation.y = o.rot
  layer.add(group)
}

MODALS.deck = () => {
  const list = chats()
  deck.ids = list.map((c) => c.id)
  deck.to = clamp(deck.to, 0, Math.max(0, list.length - 1))
  deck.pos = anim('deckpos', deck.to, 9)
  G.scrim(G.closeModal, 0)
  rect(0, 0, V.W, V.H, '#1d1c1b') // the page's own colour, so nothing shows through between the cards
  const w = cardW(),
    cx = V.W / 2,
    cy = V.H / 2 - 24,
    foot = cy + CH / 2 + 44
  if (!list.length)
    text('No chats yet. Start one and it will be here.', cx, cy, { size: 15, color: '#bdbbb5', align: 'c' })
  // back to front: the farthest card is drawn first
  const order = list.map((_, i) => i).sort((a, b) => Math.abs(b - deck.pos) - Math.abs(a - deck.pos))
  for (const i of order) {
    const t = i - deck.pos,
      a = Math.abs(t),
      z = -Math.min(a, 4) * 120,
      k = 1400 / (1400 - z), // how much smaller it looks that far back
      rot = -clamp(t * 0.38, -0.6, 0.6),
      seen = w * Math.cos(rot) * k, // its width on the screen
      off = Math.sign(t) * (Math.min(a, 1) * (w * 0.93 + 22) + Math.max(0, a - 1) * (w * 0.88 + 24)), // beside the front card, never over it
      saved = V.GA
    if (a > 3 || Math.abs(off) - seen / 2 > V.W / 2) continue
    V.GA = saved * clamp(1.25 - a * 0.4, 0, 1)
    const front = Math.round(t) === 0
    card(list[i], cx - w / 2, cy - CH / 2, w, { rot, z, shift: off / k }, front)
    V.GA = saved
    const press = () => {
      if (Math.abs(t) < 0.5) select(list[i].id)
      else {
        deck.to = i
        dirty()
      }
    }
    hit(cx + off - seen / 2, cy - (CH * k) / 2, seen, CH * k, front ? 'deckfront' : `deck${i}`, press, {
      cur: 'pointer',
    })
  }
  if (list.length) {
    text(`${Math.round(deck.pos) + 1} of ${list.length}`, cx, foot, { size: 13, color: '#bdbbb5', align: 'c', nb: 1 })
    for (const [d, ic] of /** @type {[number, string][]} */ ([
      [-1, 'chevL'],
      [1, 'chevR'],
    ])) {
      icon(ic, cx + d * 60, foot, 16, H_(`deckf${d}`) ? '#ffffff' : '#a3a19b', 1.6)
      hit(cx + d * 60 - 20, foot - 18, 40, 36, `deckf${d}`, () => flip(d))
    }
  }
  // closing is a plain word under the cards, not a cross on top of the bell
  const cw = mw('Go back', 13, 600)
  text('Go back', cx, foot + 34, { size: 13, weight: 600, color: H_('mx') ? '#ffffff' : '#8c8a84', align: 'c', nb: 1 })
  hit(cx - cw / 2 - 10, foot + 18, cw + 20, 32, 'mx', G.closeModal)
}
