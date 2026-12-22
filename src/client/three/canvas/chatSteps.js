// Usage (what we have talked about, in numbers, by day and by chat) and the account of what Zod is doing, step by step, in the chat.

import { dirty } from './appState.js'
import { plain } from './chatAsk.js'
import { ACTS, clip } from './chatSay.js'
import { rect, text } from './drawPrimitives.js'
import { icon } from './hitRegions.js'
import { imgPlane } from './markdownParser.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'
import { thumbFor } from './wallpaper.js'

const json = (b) => {
  try {
    return JSON.parse(b.text)
  } catch {
    return null
  }
}

/* ---------- what Zod is doing, step by step ---------- */
function steps(b, X, c, width) {
  const j = json(b),
    inline = Array.isArray(j?.steps)
  // a short list of what Zod did to answer (a panel's opening): small ticks, no header
  if (inline)
    return plain(X, c, width, (x, y) => {
      j.steps.forEach((t, i) => {
        icon('check', x + 6, y + 9 + i * 22, 11, '#4ec27a', 2)
        text(t, x + 22, y + 9 + i * 22, { size: 12.5, color: '#8c8a84', nb: 1 })
      })
      return j.steps.length * 22
    })
  const act = ACTS.get(j?.id)
  if (!act)
    return plain(X, c, width, (x, y) => {
      text('Earlier activity', x, y + 10, { size: 13, color: '#8c8a84' })
      return 24
    })
  return plain(X, c, width, (x, y, w) => {
    const running = act.steps.some((s) => s.run),
      bad = act.steps.some((s) => s.kind === 'danger'),
      t = act.img ? thumbFor(act.img) : null,
      ih = t ? 72 : 0,
      iw = t ? 116 : 0,
      tx = x + (t ? iw + 14 : 0)
    if (running) {
      text(G.BRL[Math.floor(performance.now() / 80) % G.BRL.length], x + (t ? iw + 14 : 0) + 6, y + 10, {
        size: 14,
        fam: MONO,
        color: '#e8b84a',
        align: 'c',
        nb: 1,
      })
      dirty()
    } else icon(bad ? 'xcirc' : 'checkc', tx + 6, y + 10, 14, bad ? '#e5534b' : '#4ec27a', 1.6)
    text(running ? 'Working on it' : bad ? 'That did not work' : 'Done', tx + 22, y + 10, {
      size: 13.5,
      weight: 600,
      color: '#ebe9e3',
    })
    let yy = y + 30
    act.steps.slice(-8).forEach((s) => {
      const col =
        s.kind === 'danger'
          ? '#e5534b'
          : s.kind === 'warning'
            ? '#d99a1f'
            : s.run
              ? '#e8b84a'
              : s.kind === 'success'
                ? '#4ec27a'
                : '#8c8a84'
      if (s.run)
        text(G.BRL[Math.floor(performance.now() / 80) % G.BRL.length], tx + 6, yy + 9, {
          size: 12,
          fam: MONO,
          color: col,
          align: 'c',
          nb: 1,
        })
      else icon(s.kind === 'danger' ? 'x' : s.kind === 'success' ? 'check' : 'chevR', tx + 6, yy + 9, 11, col, 2)
      text(clip(s.text, Math.floor((w - (tx - x) - 30) / 7)), tx + 22, yy + 9, {
        size: 12.5,
        color: s.run ? '#ebe9e3' : '#bdbbb5',
        nb: 1,
      })
      yy += 22
    })
    if (t?.state === 'ok') imgPlane(t, x, y, iw, ih, 8)
    else if (t) rect(x, y, iw, ih, '#2d2d2b', { r: 8 })
    return Math.max(yy - y, ih) + 2
  })
}

Object.assign(G.viewBlocks, { 'zod-steps': steps })
