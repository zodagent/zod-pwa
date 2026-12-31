// Themes in the chat, made entirely by the decision model, the way the Jev colour demo does it. You type a phrase (or take the wallpaper) and the model
// answers "which of these colours does this phrase (or picture) evoke?" as a probability for each named colour, drawn as stripes as wide as their
// probability; in the same request it says whether the interface is dark or light and which colours are its main, second and accent. Press stripes to
// choose those yourself. The answer is offered twice, as a dark theme and as a light one (the same colours, one question): press the one you want. The built-in themes are sentences the model makes the colours of, once. With no decision model there is nothing to make
// a theme from, and this says so.

import { THEME_SENTENCES } from '../../../shared/theme-sentences.js'
import { dirty, H_, st } from './appState.js'
import { editText } from './caret.js'
import { plain } from './chatAsk.js'
import { note } from './chatSay.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { G, V } from './shared.js'

const ROLES = ['Main', 'Second', 'Accent']

// What is being made: the words on the line (or "my wallpaper" with its colours), what the model answered, which stripes were picked.
const T = {
  q: '',
  seen: '',
  at: 0,
  asked: '',
  pic: '',
  res: null,
  err: '',
  picks: [],
  ask() {
    const q = this.q.trim()
    if (!q) return
    this.asked = q
    this.err = ''
    this.picks = []
    G.askColours(q, this.pic).then((j) => {
      if (this.asked !== q) return
      this.res = j.ok ? { ...j, q } : null
      this.err = j.ok ? '' : j.error || 'no answer'
      dirty()
    })
  },
  answer() {
    return this.res && this.res.q === this.q.trim() ? this.res : null
  },
  /** `mode`: the one of the two that was pressed; Enter takes the one the model said. */
  make(mode) {
    const a = this.answer()
    if (!a) return
    const p = G.themeFromColors?.(a.q, inMode(a, mode), this.picks.map((i) => a.stripes[i]).filter(Boolean))
    note(
      p ? 'success' : 'danger',
      p
        ? `I made a ${p.mode} theme from “${a.q}” with the colours ${a.model} gave it and switched it on.`
        : 'I could not make that theme.',
    )
    st.kb = null
    dirty()
  },
  onEnter() {
    this.make()
  },
  fromWallpaper() {
    const pic = G.pictureColours?.()
    if (!pic) return note('info', 'The wallpaper has no colours to read yet. Set a picture first.')
    this.pic = pic
    this.q = 'my wallpaper'
    this.asked = ''
    this.res = null
    note('info', `Reading the colours of the wallpaper (${pic}) and asking the decision model what they evoke.`)
  },
}

const inMode = (a, mode) => (mode ? { ...a, mode } : a)

// a colour drawn as it is: a hex one would be turned into the theme in use, and the dark strip would look light in a light window
const exact = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`

/** The model's answer as a dark theme and as a light one: a word and a strip of the theme's own colours on each line, the one the model said lit. Returns the height used. */
function twoModes(a, x, y, w) {
  const picks = T.picks.map((i) => a.stripes[i]).filter(Boolean),
    left = 58,
    row = 34
  ;['dark', 'light'].forEach((mode, i) => {
    const p = G.colourPalette(inMode(a, mode), picks),
      id = `thm${mode}`,
      label = mode === 'dark' ? 'Dark' : 'Light',
      on = a.mode === mode,
      my = y + i * row + 12
    text(label, x, my, { size: 13.5, weight: 600, color: H_(id) ? '#ffffff' : on ? '#e8b84a' : '#8c8a84', nb: 1 })
    if (H_(id)) rect(x, my + 9, mw(label, 13.5, 600), 1, '#ffffff', { opacity: 0.6 })
    let sx = x + left
    ;[
      [p.b1, 34],
      [p.b2, 14],
      [p.b3, 10],
      [p.content, 12],
      [p.primary, 14],
      [p.secondary, 9],
      [p.accent, 7],
    ].forEach(([hex, share], k, all) => {
      const bw = k === all.length - 1 ? x + w - sx : Math.round(((w - left) * share) / 100)
      rect(sx, my - 12, bw, 24, exact(hex))
      sx += bw
    })
    hit(x - 4, my - 16, w + 8, row - 2, id, () => T.make(mode))
  })
  return row * 2 - 10
}

function themes(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const pal = G.themePalette?.() || {},
      foc = st.kb === 'field' && st.field?.obj === T,
      inUse =
        st.settings.cTheme === 'custom'
          ? st.settings.themeWords
          : st.settings.cTheme && st.settings.cTheme !== 'zod'
            ? st.settings.cTheme
            : ''
    // the line you type on
    if (foc || T.q)
      editText(T.q, x + 4, y + 18, { size: 22, weight: 500, fam: MONO, color: '#f1efe9', active: foc, maxW: w - 8 })
    else
      text(inUse || 'say a look in words', x + 4, y + 18, {
        size: 22,
        weight: 500,
        fam: MONO,
        color: inUse ? '#f1efe9' : '#6f6d68',
        nb: 1,
      })
    rect(x, y + 36, w, 2, foc ? '#e8b84a' : '#f1efe9', { opacity: foc ? 1 : 0.45 })
    hit(
      x,
      y,
      w,
      46,
      'thin',
      () => {
        st.kb = 'field'
        st.field = { obj: T, key: 'q' }
        G.focusSink?.()
        dirty()
      },
      { kb: 'field', cur: 'text' },
    )
    // the question goes to the model a moment after the typing stops
    const now = performance.now()
    if (!V.dry && T.q !== T.seen) {
      T.seen = T.q
      T.at = now
      if (T.q !== 'my wallpaper') T.pic = ''
    }
    if (!V.dry && T.q.trim() && T.asked !== T.q.trim() && now - T.at > 350) T.ask()
    if (!V.dry && T.q.trim() && T.asked !== T.q.trim()) dirty()
    // the palette: the model's stripes (or the look in use while nothing is asked), press one to pick Main, Second, Accent
    const a = T.answer(),
      list = a
        ? a.stripes
        : [
            ['b1', 28],
            ['b2', 16],
            ['b3', 10],
            ['content', 18],
            ['primary', 14],
            ['secondary', 8],
            ['accent', 6],
          ].map(([k, p], i) => ({
            name: ['Page', 'Panel', 'Line', 'Text', 'Main', 'Second', 'Accent'][i],
            hex: pal[k],
            p,
          })),
      total = list.reduce((s, b) => s + b.p, 0) || 1
    let sx = x
    list.forEach((s, i) => {
      const bw = i === list.length - 1 ? x + w - sx : Math.max(3, Math.round((s.p / total) * w)),
        id = `ths${i}`,
        pick = T.picks.indexOf(i)
      rect(sx, y + 50, bw, 56, a ? exact(s.hex) : s.hex)
      if (pick >= 0) {
        rect(sx, y + 102, bw, 4, '#ffffff')
        text(ROLES[pick], sx + bw / 2, y + 120, { size: 10.5, weight: 700, color: '#e8b84a', align: 'c', nb: 1 })
      } else if (H_(id) && a) text(s.name, sx + bw / 2, y + 120, { size: 10.5, color: '#bdbbb5', align: 'c', nb: 1 })
      if (a)
        hit(sx, y + 50, bw, 56, id, () => {
          const at = T.picks.indexOf(i)
          if (at >= 0) T.picks.splice(at, 1)
          else if (T.picks.length < 3) T.picks.push(i)
          dirty()
        })
      sx += bw
    })
    // what the model said, and the six colours the theme will have
    let used = 132
    if (T.q.trim())
      text(
        a
          ? `${a.model}: ${a.stripes
              .slice(0, 3)
              .map((q) => `${q.name} ${Math.round(q.p * 100)}%`)
              .join('  ·  ')}`
          : T.err
            ? `needs a decision model: ${T.err.slice(0, 90)}`
            : 'asking the decision model…',
        x,
        y + 138,
        { size: 11.5, color: T.err ? '#d99a1f' : '#8c8a84', nb: 1 },
      )
    used = 156
    // (with no answer yet the strip above is already the look in use: no second row of colours)
    if (a) used += twoModes(a, x, y + used, w) + 14
    const chips = [
      { label: 'From wallpaper', fn: () => T.fromWallpaper() },
      {
        label: 'Zod’s own',
        fn: () => {
          st.settings.cTheme = 'zod'
          V.persist()
          G.applyLook?.()
          dirty()
          note('success', 'I am using Zod’s own look again.')
        },
      },
    ]
    // the actions are hints, not buttons: small plain words in a line, each one pressable
    let hx = x
    chips.forEach((c, i) => {
      const id = `thc${i}`,
        tw = mw(c.label, 12.5, 500)
      text(c.label, hx, y + used + 8, {
        size: 12.5,
        weight: 500,
        color: H_(id) ? '#ffffff' : '#8c8a84',
        nb: 1,
      })
      if (H_(id)) rect(hx, y + used + 17, tw, 1, '#ffffff', { opacity: 0.6 })
      hit(hx - 4, y + used - 6, tw + 8, 28, id, c.fn)
      hx += tw + 24
    })
    const h = 22
    // the built-in themes are only hints now: plain words to try. Pressing one puts it on the line, and the decision model is asked about it like anything typed
    const by = y + used + h + 14
    text('TRY', x, by, { size: 10.5, weight: 700, color: '#7d7b75', nb: 1 })
    let qx = x + 34,
      qy = by
    THEME_SENTENCES.forEach((name, i) => {
      const id = `thb${i}`,
        tw = mw(name, 12.5)
      if (qx + tw > x + w && qx > x + 34) {
        qx = x + 34
        qy += 22
      }
      const on = st.settings.cTheme === name
      text(name, qx, qy, { size: 12.5, color: on ? '#e8b84a' : H_(id) ? '#ffffff' : '#8c8a84', nb: 1 })
      if (H_(id)) rect(qx, qy + 9, tw, 1, '#ffffff', { opacity: 0.6 })
      hit(qx - 4, qy - 9, tw + 14, 20, id, () => {
        T.q = name
        T.pic = ''
        T.asked = ''
        T.res = null
        dirty()
      })
      qx += tw + 18
    })
    return used + h + 14 + (qy - by) + 28
  })
}

G.viewBlocks['zod-themes'] = themes

/** The agent asked for a theme from a few words: the decision model makes the colours, as when you type them in the theme panel. */
G.makeTheme = async (phrase) => {
  const j = await G.askColours(phrase, '')
  const p = j?.ok ? G.themeFromColors?.(phrase, { ...j, q: phrase }, []) : null
  note(
    p ? 'success' : 'danger',
    p
      ? `I made a ${p.mode} theme from “${phrase}” and switched it on.`
      : `I could not make a theme from “${phrase}”${j?.error ? `: ${j.error}` : ''}.`,
  )
  dirty()
}
