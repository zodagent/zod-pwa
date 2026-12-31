// Pictures in the chat: a small texture cache for picture files of this computer (the daemon reads them) or any image address, a thumbnail drawer, and the
// full-size viewer (a lightbox with a download button). Nothing here touches the network except GET of the picture itself.

import { dirty, H_, st } from './appState.js'
import { attIcon, replyOf } from './attached.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { drawReplyBand, REPLY_H } from './replyQuote.js'
import { G, V } from './shared.js'
import { fit } from './suggestModel.js'

const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|avif)(\?.*)?$/i
const cache = new Map()

/** A picture the chat can show: something attached ({ name, kind, path }) or just a name or address. One the daemon cannot give is a name, not an empty frame. */
export function isImg(f) {
  if (!f) return false
  if (typeof f === 'string') return IMG_EXT.test(f)
  return f.kind === 'file' && !!f.path && IMG_EXT.test(f.path) && cache.get(`${fileUrl(f.path)}|360`)?.state !== 'err'
}

/** How much room the composer's attachment row needs above it: none, a slim row of names, or a row of pictures; and the quote of a reply over it. */
const chipsH = () => (st.att.some(isImg) ? 62 : st.att.some((a) => a.kind !== 'reply') ? 38 : 0)
export const attRowH = () => chipsH() + (replyOf(st.att) ? REPLY_H : 0)

const fileUrl = (path) => `/api/workspace/picture?path=${encodeURIComponent(path)}`

/** { url, name } of a picture. */
function refOf(f) {
  if (typeof f === 'string') return { url: f, name: f.split('/').pop() || 'image' }
  return { url: f.url || (f.path ? fileUrl(f.path) : ''), name: f.name || 'image' }
}

/** The texture of a picture, loaded once (resized to `maxW`); `state` is 'l' while loading, 'ok' when ready, 'err' when it cannot be shown. */
function imgFor(url, maxW = 480) {
  const key = `${url}|${maxW}`
  let t = cache.get(key)
  if (t) return t
  t = { state: 'l', tex: null, w: 1, h: 1 }
  cache.set(key, t)
  fetch(url)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((b) => createImageBitmap(b))
    .then(async (bmp) => {
      let b = bmp
      if (bmp.width > maxW) {
        b = await createImageBitmap(bmp, {
          resizeWidth: maxW,
          resizeHeight: Math.round((bmp.height * maxW) / bmp.width),
          resizeQuality: 'high',
        })
        bmp.close()
      }
      t.tex = G.mkTex(b)
      t.w = b.width
      t.h = b.height
      t.state = 'ok'
    })
    .catch(() => {
      t.state = 'err'
    })
    .finally(() => dirty())
  if (cache.size > 80) {
    for (const [k, v] of cache) {
      if (cache.size <= 60) break
      if (v.state === 'ok' && !k.startsWith(st.viewer?.url || '\0')) {
        try {
          v.tex.dispose()
        } catch (_e) {}
        cache.delete(k)
      }
    }
  }
  return t
}

/** The size a picture takes in a box of at most maxW by maxH, in its own proportions (16:9 until it has loaded). */
export function fitImage(url, maxW, maxH) {
  const t = imgFor(url, 640)
  const k = t.state === 'ok' ? Math.min(maxW / t.w, maxH / t.h, 1) : 0
  return k
    ? { w: Math.round(t.w * k), h: Math.round(t.h * k) }
    : { w: maxW, h: Math.min(maxH, Math.round((maxW * 9) / 16)) }
}

/** Opens the picture full size. */
function openViewer(f) {
  const r = refOf(f)
  if (!r.url) return
  st.viewer = r
  st.modal = { type: 'viewer' }
  dirty()
}

/** A picture in a box, cropped to fill it (rounded). Clicking it opens the viewer. Returns true if it was drawn as a picture. */
export function drawThumb(f, x, y, w, h, id, r = 10) {
  const ref = refOf(f),
    t = ref.url ? imgFor(ref.url, 360) : null
  rect(x, y, w, h, '#262625', { r })
  if (t?.state === 'ok') G.imgPlane(t, x, y, w, h, r)
  else if (t?.state === 'l') {
    text('…', x + w / 2, y + h / 2, { size: 16, color: '#6f6d68', align: 'c' })
    dirty()
  } else icon('image', x + w / 2, y + h / 2, 18, '#6f6d68', 1.4)
  if (H_(id)) rect(x, y, w, h, '#ffffff', { r, opacity: 0.08 })
  hit(x, y, w, h, id, () => openViewer(f), { cur: 'pointer' })
  return t?.state === 'ok'
}

/** Save the picture through the browser. One of the daemon's is fetched first: only the page itself can ask for it, a link cannot. */
async function downloadImg(ref) {
  const a = document.createElement('a'),
    own = ref.url.startsWith('/api/'),
    blob = own ? await fetch(ref.url).then((r) => (r.ok ? r.blob() : null)) : null
  if (own && !blob) return
  a.href = blob ? URL.createObjectURL(blob) : ref.url
  a.download = ref.name || 'image'
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  if (blob) setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

/** The full-size viewer (registered as a modal by the app's modal layer). */
export const drawViewer = () => {
  const ref = st.viewer
  if (!ref) return
  const Ws = V.W,
    Hs = V.H
  rect(0, 0, Ws, Hs, '#000000', { opacity: 0.72 })
  hit(0, 0, Ws, Hs, 'vwbg', () => G.closeModal(), { cur: 'default' })
  const t = imgFor(ref.url, 1800),
    maxW = Math.min(Ws - 48, Ws * 0.88),
    maxH = Hs - 150
  if (t.state === 'ok') {
    const k = Math.min(maxW / t.w, maxH / t.h, 1.5),
      w = Math.round(t.w * k),
      h = Math.round(t.h * k),
      x = Math.round((Ws - w) / 2),
      y = Math.round((Hs - h) / 2 - 14)
    hit(x, y, w, h, 'vwimg', () => {}, { cur: 'default' })
    G.imgPlane(t, x, y, w, h, 12)
  } else {
    text(t.state === 'err' ? 'This picture could not be shown.' : 'Loading…', Ws / 2, Hs / 2, {
      size: 15,
      color: '#c9c7c1',
      align: 'c',
    })
    if (t.state === 'l') dirty()
  }
  // the bar: its name, Download, Close
  const nm = String(ref.name || 'image'),
    bw = Math.min(Ws - 32, mw(nm, 13, 500) + 230),
    bx = Math.round((Ws - bw) / 2),
    by = Hs - 62
  rect(bx, by, bw, 40, '#1d1c1b', { r: 20, stroke: '#33322f' })
  text(nm, bx + 20, by + 20, { size: 13, weight: 500, color: '#e3e1db' })
  const dh = H_('vwdl'),
    xh = H_('vwx')
  text('Save', bx + bw - 86, by + 20, { size: 13, color: dh ? '#ffffff' : '#a3a19b' })
  hit(bx + bw - 100, by + 6, 74, 28, 'vwdl', () => downloadImg(ref))
  icon('x', bx + bw - 22, by + 20, 14, xh ? '#ffffff' : '#a3a19b', 1.6)
  hit(bx + bw - 38, by + 6, 28, 28, 'vwx', () => G.closeModal())
}

/** A picture attached to the next message, in the composer's row: its thumbnail and a small cross. Returns the width it took. */
function drawAttThumb(a, i, ax, ay) {
  drawThumb(a, ax, ay - 56, 54, 54, `ath${i}`, 10)
  rect(ax + 44, ay - 60, 18, 18, '#1d1c1b', { r: 9, stroke: '#33322f' })
  icon('x', ax + 53, ay - 51, 9, H_(`rm${i}`) ? '#ffffff' : '#a3a19b', 1.8)
  hit(ax + 42, ay - 62, 22, 22, `rm${i}`, () => {
    st.att.splice(i, 1)
    dirty()
  })
  return 62
}

/** A long name keeps its start and its extension. */
const clip = (s) => fit((t) => mw(t, 12.5), s, 220, 'middle')

/** The attachment row above a composer: a photo as a thumbnail, any other file as a chip with its name; each has a cross to take it off.
    `ax` is the left edge, `ay` the bottom of the row (the top of the composer's box). Returns the height it took. */
export function drawAttRow(ax, ay, w0) {
  const gap = 8
  if (replyOf(st.att)) drawReplyBand(ax, ay - chipsH(), w0)
  st.att.forEach((a, i) => {
    if (a.kind === 'reply') return
    const label = clip(a.name)
    if (isImg(a)) {
      ax += drawAttThumb(a, i, ax, ay)
      return
    }
    const w = mw(label, 12.5) + 50
    icon(attIcon(a), ax + 8, ay - 16, 13, '#8c8a84', 1.4)
    text(label, ax + 22, ay - 16, { size: 12.5, color: '#bdbbb5', nb: 1 })
    icon('x', ax + w - 14, ay - 16, 11, H_(`rm${i}`) ? '#f1efe9' : '#8c8a84', 1.6)
    hit(ax + w - 24, ay - 28, 22, 24, `rm${i}`, () => {
      st.att.splice(i, 1)
      dirty()
    })
    ax += w + gap
  })
  return attRowH()
}

/** A picture the assistant wrote as ![alt](address): shown in the reply up to a comfortable size; a click opens it full size. */
export function drawMdImage(b, X, c, bi) {
  const t = imgFor(b.url, 640),
    k = t.state === 'ok' ? Math.min(1, 420 / t.w, 280 / t.h) : 1,
    iw = t.state === 'ok' ? Math.round(t.w * k) : 240,
    ih = t.state === 'ok' ? Math.round(t.h * k) : 140
  drawThumb({ url: b.url, name: b.alt || b.url.split('/').pop() }, X, c - 12, iw, ih, `mdimg${bi}`, 12)
  if (b.alt) text(b.alt, X, c - 12 + ih + 14, { size: 12, color: '#8c8a84' })
  const bottom = c - 12 + ih + (b.alt ? 24 : 6)
  return { bottom, c: bottom + 16 }
}
