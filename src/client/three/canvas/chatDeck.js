// ── The chat deck: your chats as a stack of cards in depth ────────────────────────────────────────────────────────────────────────────────
// Ctrl Shift H (or "Flip through chats" in the search box): the chat you are in comes to the front and the older ones sit behind it, turned and
// receding, like a rack of cards. Arrow keys, the wheel or a click flip through them; Enter (or a click on the front card) opens one.
// Each card is drawn flat like everything else, then lifted into its own 3D group (turned about its middle and pushed back along z).
import * as THREE from 'three'
import { MODALS } from './appCatalog.js'
import { dirty, H_, msgsOf, select, st } from './appState.js'
import { rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { anim, DS, LAYERS } from './renderCore.js'
import { sayWords } from './sayWords.js'
import { G, V } from './shared.js'
import { wrap } from './uiControls.js'

const CW = 360, // card size
  CH = 220

const deck = { pos: 0, to: 0, ids: [] }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

/** The chats, the one you are in first. */
function chats() {
  const all = V.convs.slice(),
    cur = all.findIndex((c) => c.id === st.sel)
  return cur > 0 ? [all[cur], ...all.slice(0, cur), ...all.slice(cur + 1)] : all
}

const preview = (id) => {
  const list = msgsOf(id) || [],
    last = [...list].reverse().find((m) => sayWords(m?.t))
  return { n: list.length, text: last ? sayWords(last.t).slice(0, 220) : 'Nothing said yet.' }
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

/** Draw one card flat at (x, y), then lift what was drawn into a group that is turned and pushed back. */
function card(c, x, y, o, t) {
  const layer = LAYERS[1],
    from = layer.children.length,
    pv = preview(c.id)
  rect(x, y, CW, CH, '#2a2a28', { r: 0 }) // flat: no border, the front one has a gold strip
  rect(x, y, CW, 4, t === 0 ? DS.accent : '#454543')
  let title = String(c.title || 'Chat')
  if (title.length > 30) title = `${title.slice(0, 29)}…`
  text(title, x + 22, y + 38, { size: 17, weight: 600, color: '#f1efe9' })
  text(`${pv.n} message${pv.n === 1 ? '' : 's'}`, x + 22, y + 60, { size: 12.5, color: '#8c8a84' })
  wrap(pv.text, CW - 44, 13.5)
    .slice(0, 5)
    .forEach((l, i) => {
      text(l, x + 22, y + 94 + i * 22, { size: 13.5, color: '#bdbbb5' })
    })
  const group = new THREE.Group(),
    px = x + CW / 2,
    py = y + CH / 2
  for (const m of layer.children.splice(from)) {
    m.position.x -= px
    m.position.y += py
    group.add(m)
  }
  group.position.set(px, -py, o.z)
  group.rotation.y = o.rot
  layer.add(group)
}

MODALS.deck = () => {
  const list = chats()
  deck.ids = list.map((c) => c.id)
  deck.to = clamp(deck.to, 0, Math.max(0, list.length - 1))
  deck.pos = anim('deckpos', deck.to, 9)
  G.scrim(G.closeModal, 0)
  rect(0, 0, V.W, V.H, '#1d1c1b', { opacity: 0.97 }) // the page's own colour: the chat behind does not show through the words
  const cx = V.W / 2,
    cy = V.H / 2 - 10
  if (!list.length) {
    text('No chats yet. Start one and it will be here.', cx, cy, { size: 15, color: '#bdbbb5', align: 'c' })
    return
  }
  // back to front: the farthest card is drawn first
  const order = list.map((_, i) => i).sort((a, b) => Math.abs(b - deck.pos) - Math.abs(a - deck.pos))
  for (const i of order) {
    const t = i - deck.pos,
      s = Math.sign(t),
      a = Math.abs(t),
      shift = t * 74 + s * Math.min(a, 1) * 190,
      o = { rot: -clamp(t * 0.62, -1.05, 1.05), z: -Math.min(a, 4) * 120 },
      saved = V.GA
    if (a > 3.6) continue
    V.GA = saved * clamp(1.2 - a * 0.3, 0, 1)
    card(list[i], cx - CW / 2, cy - CH / 2, o, Math.round(t))
    V.GA = saved
    // where the card is on the screen now (its width is foreshortened by the turn), so a click lands on it
    const w = CW * Math.cos(o.rot) * (1400 / (1400 - o.z)),
      h = CH * (1400 / (1400 - o.z)),
      bx = cx + shift * (1400 / (1400 - o.z)) - w / 2
    // the card's group sits at the middle of the screen: shift it sideways
    LAYERS[1].children.at(-1).position.x += shift
    hit(
      bx,
      cy - h / 2,
      w,
      h,
      `deck${i}`,
      () => {
        if (Math.abs(t) < 0.5) select(list[i].id)
        else {
          deck.to = i
          dirty()
        }
      },
      {
        cur: 'pointer',
      },
    )
  }
  const n = list.length,
    at = Math.round(deck.pos) + 1
  text(`${at} of ${n}`, cx, cy + CH / 2 + 56, { size: 13, color: '#bdbbb5', align: 'c' })
  text('← → or scroll to flip   ↵ to open', cx, cy + CH / 2 + 80, { size: 12, color: '#8c8a84', align: 'c' })
  // closing is a plain word here, under the cards (an x in the corner sat on the bell)
  text('Close', cx, cy + CH / 2 + 108, { size: 12.5, weight: 600, color: H_('mx') ? '#ffffff' : DS.accent, align: 'c' })
  hit(cx - 34, cy + CH / 2 + 95, 68, 26, 'mx', G.closeModal)
  for (const [d, ic, bx] of /** @type {[number, string, number][]} */ ([
    [-1, 'chevL', cx - 64],
    [1, 'chevR', cx + 64],
  ])) {
    icon(ic, bx, cy + CH / 2 + 56, 16, H_(`deckf${d}`) ? '#ffffff' : '#a3a19b', 1.8)
    hit(bx - 18, cy + CH / 2 + 42, 36, 28, `deckf${d}`, () => flip(d))
  }
}
