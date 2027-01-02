import * as THREE from 'three'
import { dirty, st } from './appState.js'
import { toast } from './chatActions.js'
import { store } from './renderCore.js'
import { WALL_API } from './sendAndReply.js'
import { G, V } from './shared.js'
import { thumbBitmap } from './wallThumb.js'
import { makeWarm } from './wallWarm.js'

// the picture that used to ship as the default is gone: a saved choice of it is the same as no choice, so a random one is picked
const noBuiltIn = (u) => (/\/wallpapers\/default\.jpg$/.test(String(u || '')) ? '' : u)
export const wall = {
  // no wallpaper is built in: the first run picks a random one from the wallpaper service (bootWall), and the choice is kept
  url: noBuiltIn(store.get('wallUrl', '')),
  t: [null, null],
  blur: [null, null],
  s: [
    [1, 1],
    [1, 1],
  ],
  mix: 1,
  loading: false,
  err: null,
  list: [],
  listLoading: false,
  listErr: null,
  thumbs: new Map(),
  local: new Map(), // original address -> the preview already on this computer (the wallpaper library keeps them as files)
  total: 0,
  queue: [],
  active: 0,
  t0: performance.now(),
  par: [0, 0],
  page: 0,
  name: '',
}

st.wp = { cat: 'all', type: 'all', color: 'all' }

Object.assign(st.settings, { wallOn: true, parallax: true }, store.get('settings', {}))

st.sideTab = 0
st.notifs = 9

export const wallOn = () => !!(wall.t[1] && st.settings.wallOn && (st.settings.wallTarget || 'both') !== 'desktop')

async function fetchBitmap(url, maxW, thumb) {
  const r = await fetch(url, { mode: 'cors' })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  if (thumb) {
    try {
      return await createImageBitmap(await r.blob(), { resizeWidth: maxW, resizeQuality: 'medium' })
    } catch (_e) {
      /* older browsers: fall through */
    }
  }
  let bmp = await createImageBitmap(await r.blob())
  if (bmp.width > maxW) {
    const s = maxW / bmp.width,
      b2 = await createImageBitmap(bmp, {
        resizeWidth: maxW,
        resizeHeight: Math.round(bmp.height * s),
        resizeQuality: 'high',
      })
    bmp.close()
    bmp = b2
  }
  return bmp
}

function mkTex(src) {
  const t = new THREE.Texture(src)
  t.colorSpace = THREE.SRGBColorSpace
  t.flipY = false
  t.generateMipmaps = false
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

function blurFrom(bmp) {
  // the blur is a 56 px picture in the end: the first, biggest step only needs to be fast ('high' on a 4096 px picture took the longest of all)
  const step = (src, w, q = 'medium') => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = Math.max(8, Math.round((w * bmp.height) / bmp.width))
    const g = c.getContext('2d')
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = /** @type {ImageSmoothingQuality} */ (q)
    g.drawImage(src, 0, 0, c.width, c.height)
    return c
  }
  return mkTex(step(step(step(bmp, 640, 'low'), 160), 56))
}

// the wallpaper is loaded as sharp as the screen can use (every graphics card takes 4096 wide); only the picker's previews are small
const WALL_CAP = 4096
// no sharper than this screen can show (a 1080p screen does not need a 4096 px picture: it only costs download and decode time)
const wallMax = () =>
  Math.min(
    WALL_CAP,
    Math.max(1280, Math.ceil(Math.max(screen.width || 0, innerWidth) * (window.devicePixelRatio || 1))),
  )

/* a picture from the web is first cached and resized by the server (one download, a display-sized copy), then every later use is a local file */
async function fetchWallBitmap(url) {
  if (/^https?:/.test(url) && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) {
    try {
      const c = await fetch('/api/wallpaper/cache', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      }).then((r) => r.json())
      if (c?.ok && c.url) return await fetchBitmap(c.url, wallMax())
    } catch (_e) {
      /* fall back to the original address */
    }
  }
  return fetchBitmap(url, wallMax())
}

const { prepare, keepOnly } = makeWarm({ fetchWallBitmap, blurFrom })

export async function setWall(url, quiet) {
  if (st.vid) {
    try {
      st.vid.el.pause()
      st.vid.el.src = ''
    } catch (_e) {}
    st.vid = null
    try {
      store.set('wallVideo', '')
    } catch (_e) {}
  }
  wall.setting = { url, t0: performance.now() } // the picker shows this picture as being set until it is (or failed)
  dirty()
  if (wall.loading) {
    wall.pending = { url, quiet }
    return
  }
  wall.loading = true
  wall.err = null
  dirty()
  if (!quiet) toast('Loading wallpaper…')
  try {
    const { bmp, bl } = await prepare(url),
      tex = mkTex(bmp)
    const old = wall.t[0]
    wall.t[0] = wall.t[1] || tex
    wall.blur[0] = wall.blur[1] || bl
    wall.s[0] = wall.s[1]
    wall.t[1] = tex
    wall.blur[1] = bl
    try {
      wall.pal = G.paletteFrom(bl.image)
    } catch (_e) {
      wall.pal = null
    }
    G.wallThemeAuto?.(wall.pal, quiet) // picking a picture matches the app to its colours (the mode-aware Custom theme)
    wall.s[1] = [bmp.width, bmp.height]
    if (old && old !== wall.t[0]) old.dispose()
    wall.mix = 0
    wall.url = url
    wall.t0 = performance.now()
    wall.name = url.startsWith('data:')
      ? 'Your picture'
      : decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, '')
    store.set('wallUrl', url)
    if (!url.startsWith('data:') && !url.startsWith('blob:')) st.settings.wallUrl = url // kept in the app's own settings file, not only in this browser
    st.settings.wallOn = true
    V.persist()
    if (!quiet) toast('Wallpaper set')
    G.desktopWall?.(quiet)
    keepOnly(url)
  } catch (e) {
    wall.err = String(e.message || e)
    if (!quiet) toast('Could not load that wallpaper')
  }
  wall.loading = false
  if (!wall.pending && wall.setting) {
    wall.done = wall.err ? null : { url: wall.setting.url, at: performance.now() } // a short "set" flash on the picture
    wall.setting = null
  }
  dirty()
  if (wall.pending) {
    const p = wall.pending
    wall.pending = null
    if (p.url !== wall.url) setWall(p.url, p.quiet)
  }
}

st.uploads = (() => {
  try {
    return (store.get('uploads', []) || []).filter((u) => !String(u).startsWith('data:'))
  } catch (_e) {
    return []
  }
})()

export function uploadWall() {
  const inp = document.createElement('input')
  inp.type = 'file'
  inp.accept = 'image/*,video/mp4,video/webm,video/ogg,video/quicktime'
  inp.onchange = async () => {
    const f = inp.files?.[0]
    if (!f) return
    if (f.type.startsWith('video/')) {
      setVideoWall(URL.createObjectURL(f), f.name.replace(/\.[a-z0-9]+$/i, ''))
      return
    }
    try {
      // the picture goes to the server as it is (no shrinking here): the server keeps the original and a sharp copy, so it is never uploaded or
      // downloaded again, and it is still there after a restart
      const dataUrl = await new Promise((res, rej) => {
        const rd = new FileReader()
        rd.onload = () => res(String(rd.result))
        rd.onerror = () => rej(new Error('read'))
        rd.readAsDataURL(f)
      })
      const r = await fetch('/api/wallpaper/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dataUrl, name: f.name }),
      }).then((x) => x.json())
      if (!r?.ok) throw new Error(r?.error || 'save')
      const url = r.url.replace(/^https?:\/\/(127\.0\.0\.1|localhost):\d+/, '') // the address without the port: the same file whichever port Zod runs on
      st.uploads = [url].concat(st.uploads.filter((u) => u !== url)).slice(0, 12)
      st.settings.wallUploads = st.uploads
      try {
        store.set('uploads', st.uploads)
      } catch (_e) {}
      wall.page = 0
      setWall(url)
    } catch (_e) {
      toast('Could not read that image', null, 'danger')
    }
  }
  inp.click()
}

/** take one of your own pictures out of "your pictures" (the wallpaper that is showing stays until you pick another) */
export function removeUpload(url) {
  st.uploads = st.uploads.filter((u) => u !== url)
  st.settings.wallUploads = st.uploads
  try {
    store.set('uploads', st.uploads)
  } catch (_e) {}
  V.persist()
  toast('Picture removed from your pictures')
  dirty()
}

export async function setVideoWall(url, name) {
  try {
    const el = document.createElement('video')
    el.muted = true
    el.loop = true
    el.playsInline = true
    el.crossOrigin = 'anonymous'
    el.src = url
    el.preload = 'auto'
    await new Promise((res, rej) => {
      el.onloadeddata = res
      el.onerror = () => rej(new Error('video'))
      setTimeout(() => rej(new Error('timeout')), 15000)
    })
    await el.play()
    const vt = new THREE.VideoTexture(el)
    vt.colorSpace = THREE.SRGBColorSpace
    vt.flipY = false
    vt.generateMipmaps = false
    vt.minFilter = vt.magFilter = THREE.LinearFilter
    const bc = document.createElement('canvas')
    bc.width = 64
    bc.height = Math.max(8, Math.round((64 * el.videoHeight) / el.videoWidth))
    const bg = bc.getContext('2d')
    bg.drawImage(el, 0, 0, bc.width, bc.height)
    const bt = mkTex(bc)
    const old = wall.t[0]
    wall.t[0] = wall.t[1] || vt
    wall.blur[0] = wall.blur[1] || bt
    wall.s[0] = wall.s[1]
    wall.t[1] = vt
    wall.blur[1] = bt
    wall.s[1] = [el.videoWidth, el.videoHeight]
    try {
      wall.pal = G.paletteFrom(bc)
    } catch (_e) {
      wall.pal = null
    }
    G.wallThemeAuto?.(wall.pal, false) // a picked video is an explicit pick
    if (old && old !== wall.t[0] && old.dispose) old.dispose()
    wall.mix = 0
    wall.url = url
    wall.name = name || 'Video'
    wall.t0 = performance.now()
    st.settings.wallOn = true
    if (st.vid) {
      try {
        st.vid.el.pause()
      } catch (_e) {}
    }
    st.vid = { el, bc, bg, bt, t: 0 }
    if (/^https?:/.test(url)) {
      try {
        store.set('wallVideo', url)
      } catch (_e) {}
    }
    V.persist()
    toast('Video wallpaper set')
    dirty()
  } catch (_e) {
    toast('Could not play that video. Use an mp4 or webm file.', null, 'danger')
  }
}

export function stepVideoWall(now) {
  const v = st.vid
  if (!v) return
  if (now - v.t > 220) {
    v.t = now
    try {
      v.bg.drawImage(v.el, 0, 0, v.bc.width, v.bc.height)
      v.bt.needsUpdate = true
    } catch (_e) {}
  }
}

/* WallWidgy answers at most 10 random pictures per call, and some filters have only a handful, so a list is built from several calls (without repeats) until
   it has enough or the service has nothing new. A filter mix with no match is an empty list, not an error; a failed call is an error. */
async function apiOnce(f, n) {
  const q = new URLSearchParams({ count: String(Math.min(10, Math.max(1, n))) })
  if (f.cat !== 'all') q.set('category', f.cat)
  if (f.type !== 'all') q.set('type', f.type)
  if (f.color !== 'all') q.set('color', f.color)
  const r = await fetch(`${WALL_API}?${q.toString()}`),
    j = await r.json().catch(() => ({}))
  if (j.error) {
    if (/No wallpapers found/i.test(String(j.error))) return []
    throw new Error(j.error)
  }
  if (!r.ok) throw new Error(`The wallpaper service answered ${r.status}`)
  return Array.isArray(j.wallpapers) ? j.wallpapers : []
}

export async function apiList(count, f = st.wp, have = []) {
  const seen = new Set(have),
    out = []
  let dry = 0
  // three calls at a time instead of one after another: the service answers ten random pictures per call
  for (let i = 0; i < 4 && out.length < count && dry < 2; i++) {
    const rounds = await Promise.all([0, 1, 2].map(() => apiOnce(f, count - out.length).catch(() => [])))
    let got = 0
    for (const u of rounds.flat())
      if (!seen.has(u) && out.length < count) {
        seen.add(u)
        out.push(u)
        got++
      }
    dry = got ? 0 : dry + 1
  }
  return out
}

/* when the filters together match nothing, say which single filter to relax and how many pictures that gives */
async function wallRelax(f = st.wp) {
  const opts = [
    ['type', 'Any device', 'any device'],
    ['cat', 'Any category', 'any category'],
    ['color', 'Any colour', 'any colour'],
  ].filter(([k]) => f[k] !== 'all')
  if (!opts.length) return []
  const res = await Promise.all(
    opts.map(([k, lab, words]) => apiList(10, { ...f, [k]: 'all' }).then((l) => ({ k, lab, words, n: l.length }))),
  )
  return res.filter((r) => r.n > 0)
}

const isAll = (f) => f.cat === 'all' && f.type === 'all' && f.color === 'all'

/* no filters: the list comes from the server's own library (a file), a page at a time, so "load more" is instant and ends when the library does */
async function loadLibrary(append) {
  const first = append ? wall.list.length : 0,
    r = await fetch(`/api/wallpaper/library?offset=${first}&limit=24`).then((x) => x.json())
  if (!r?.ok) throw new Error(r?.error || 'The wallpaper library is not ready yet')
  for (const it of r.items) if (it.thumb) wall.local.set(it.url, it.thumb)
  const urls = r.items.map((it) => it.url)
  wall.list = append ? wall.list.concat(urls.filter((u) => !wall.list.includes(u))) : urls
  wall.total = r.total
  wall.noMore = first + r.items.length >= r.total
  if (append && urls.length) wall.page = Math.floor(first / (wall.per || 8))
  wall.listLoading = false
  prefetchThumbs()
  dirty()
}

export async function loadList(append, auto) {
  if (wall.listLoading) return
  wall.listLoading = true
  wall.listErr = null
  const key = JSON.stringify(st.wp)
  if (!append) {
    wall.list = []
    wall.page = 0
    wall.noMore = false
    wall.relax = null
    if (!auto) wall.note = ''
  }
  dirty()
  try {
    if (isAll(st.wp) && !wall.libDown) {
      try {
        return await loadLibrary(append)
      } catch (_e) {
        wall.libDown = true // the server's list is not there: this panel uses the live service until the next start
      }
    }
    const have = append ? wall.list : [],
      l = await apiList(12, st.wp, have),
      first = wall.list.length
    if (key !== JSON.stringify(st.wp)) {
      wall.listLoading = false
      return
    } /* the filters changed while this was loading: the newer load wins */
    wall.list = append ? wall.list.concat(l) : l
    if (append && !l.length) {
      wall.noMore = true
      toast('That is every wallpaper for these filters')
    } else if (append) {
      const per = wall.per || 8
      wall.page = Math.floor(first / per)
    }
    if (!wall.list.length && !append) {
      /* nothing matches every filter: widen the first filter that gives pictures (device, then category, then colour) and say so */
      const rl = await wallRelax()
      if (key !== JSON.stringify(st.wp)) {
        wall.listLoading = false
        return
      }
      wall.relax = rl
      if (rl.length && !auto) {
        const r = rl[0]
        wall.note =
          'No ' +
          (st.wp.type !== 'all' && r.k === 'type' ? `${st.wp.type} ` : '') +
          'wallpapers matched everything, so this shows ' +
          r.words +
          '.'
        st.wp = { ...st.wp, [r.k]: 'all' }
        wall.listLoading = false
        return loadList(false, true)
      }
    }
  } catch (e) {
    wall.listErr = String(e.message || 'Network error')
  }
  wall.listLoading = false
  prefetchThumbs()
  dirty()
}

export function thumbFor(url) {
  let t = wall.thumbs.get(url)
  if (!t) {
    t = { state: 'q', tex: null, w: 1, h: 1 }
    wall.thumbs.set(url, t)
    wall.queue.unshift(url)
    pumpThumbs()
  } else if (t.state === 'q') {
    // one on screen right now goes before the ones being fetched in the background
    const i = wall.queue.indexOf(url)
    if (i > 0) {
      wall.queue.splice(i, 1)
      wall.queue.unshift(url)
    }
  }
  return t
}

/** Download the small pictures of the whole list in the background, so the panel is already full when it opens and when the page turns. */
function prefetchThumbs() {
  for (const url of wall.list.slice(0, PREFETCH)) {
    if (wall.thumbs.has(url)) continue
    wall.thumbs.set(url, { state: 'q', tex: null, w: 1, h: 1 })
    wall.queue.push(url)
  }
  pumpThumbs()
}

const PREFETCH = 72
const PARALLEL = 10
function trimThumbs() {
  // the pictures shown (the first `wallN`, and yours) are never thrown away: dropping one on screen made it reload and flicker
  const keep = new Set([...wall.list.slice(0, Math.max(PREFETCH, st.wallN || 0)), ...(st.uploads || [])])
  if (wall.thumbs.size <= keep.size + 40) return
  for (const [u, t] of wall.thumbs) {
    if (wall.thumbs.size <= keep.size + 24) break
    if (t.state === 'ok' && !keep.has(u)) {
      t.tex?.dispose?.()
      wall.thumbs.delete(u)
    }
  }
}

function pumpThumbs() {
  while (wall.active < PARALLEL && wall.queue.length) {
    const url = wall.queue.shift(),
      t = wall.thumbs.get(url)
    wall.active++
    t.state = 'l'
    thumbBitmap([wall.local.get(url), url], (u) => fetchBitmap(u, 420, true))
      .then((b) => {
        t.tex = mkTex(b)
        t.w = b.width
        t.h = b.height
        t.state = 'ok'
        trimThumbs()
      })
      .catch(() => {
        t.state = 'err'
      })
      .finally(() => {
        wall.active--
        dirty()
        pumpThumbs()
      })
  }
}

export const WALL_VS =
  'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'

export const WALL_FS = `varying vec2 vUv;
uniform sampler2D uT0; uniform sampler2D uT1; uniform sampler2D uB0; uniform sampler2D uB1; uniform float uBlur; uniform float uMix; uniform vec2 uS0; uniform vec2 uS1; uniform vec2 uRes;
uniform vec4 uRect; uniform vec4 uClip; uniform float uRad; uniform float uDim; uniform vec2 uPar; uniform vec3 uTint; uniform float uTintA; uniform float uZoom; uniform vec2 uVis; uniform float uVisF; uniform vec4 uN0; uniform vec4 uN1; uniform vec4 uN2; uniform vec4 uN3; uniform vec4 uN4; uniform vec4 uN5; uniform vec4 uN6; uniform vec4 uN7; uniform vec4 uN8; uniform float uNR; uniform vec2 uMouse; uniform float uMA; uniform float uWT; uniform float uAmb; uniform vec4 uAR[8]; uniform vec4 uAQ[8]; uniform vec4 uLB[6]; uniform float uLS[6]; uniform vec4 uQ; uniform sampler2D uProf; uniform float uProfH; uniform float uPL; uniform float uPR; uniform float uPE;
float sdr(vec2 p, vec4 r, float rad){ vec2 c = r.xy + r.zw * 0.5; vec2 q = abs(p - c) - r.zw * 0.5 + rad; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad; }
float smn(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smx(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
float shape(vec2 p){
  vec2 cc = uClip.xy + uClip.zw * 0.5; vec2 q = abs(p - cc) - uClip.zw * 0.5 + uRad; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
  if (uN0.z > 0.0) d = smx(d, -sdr(p, uN0, 16.0), uNR); if (uN1.z > 0.0) d = smx(d, -sdr(p, uN1, 16.0), uNR); if (uN2.z > 0.0) d = smx(d, -sdr(p, uN2, 16.0), uNR); if (uN3.z > 0.0) d = smx(d, -sdr(p, uN3, 16.0), uNR); if (uN4.z > 0.0) d = smx(d, -sdr(p, uN4, 16.0), uNR); if (uN5.z > 0.0) d = smx(d, -sdr(p, uN5, 16.0), uNR); if (uN6.z > 0.0) d = smx(d, -sdr(p, uN6, 16.0), uNR); if (uN7.z > 0.0) d = smx(d, -sdr(p, uN7, 16.0), uNR); if (uN8.z > 0.0) d = smx(d, -sdr(p, uN8, 22.0), uNR);
  return d;
}
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ return vn(p) * 0.65 + vn(p * 2.03 + 7.1) * 0.35; }
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0); return length(pa - ba * h); }
float attract(vec2 p, float d, vec4 R, vec4 Q){
  float s = Q.w; if (s < 0.01) return d;
  vec2 c = R.xy + R.zw * 0.5, q = Q.xy;
  vec4 Ri = vec4(R.xy - 3.0 * s, R.zw + 6.0 * s); float da = sdr(p, Ri, min(11.0, Ri.w * 0.5));
  float tube = sdSeg(p, q, c) - min(15.0, R.w * 0.42) * s; da = smn(da, tube, 28.0);
  float k = 40.0; return Q.z > 0.0 ? smn(d, da, k) : smx(d, -da, k);
}
float liquid(vec2 p, float d){
  if (uPE > 0.5) { vec2 pr = texture2D(uProf, vec2(clamp(p.y / uProfH, 0.0, 1.0), 0.5)).rg * 510.0; if (pr.x > 0.5) d = smn(d, max((uPL - pr.x) - p.x, p.x - uPL), 16.0); if (pr.y > 0.5) d = smn(d, max(p.x - (uPR + pr.y), uPR - p.x), 16.0); }
  for (int i = 0; i < 6; i++) { float sg = uLS[i]; if (sg != 0.0) { vec4 L = uLB[i]; float dl = sdr(p, vec4(L.xy - L.zw, L.zw * 2.0), min(24.0, min(L.z, L.w))); d = sg > 0.0 ? smn(d, dl, 22.0) : smx(d, -dl, 22.0); } }
  for (int i = 0; i < 8; i++) d = attract(p, d, uAR[i], uAQ[i]);
  if (uAmb > 0.001) { d += (0.45 * sin(dot(p, vec2(0.046, 0.031)) - uWT * 2.1) + 0.3 * sin(dot(p, vec2(-0.029, 0.052)) - uWT * 1.6)) * uAmb; }
  if (uMA < 0.001) return d;
  float dm = shape(uMouse); float sgn = tanh(dm / 12.0);
  float s = smoothstep(120.0, 30.0, abs(dm)) * uMA;
  vec2 r = p - uMouse; float g = exp(-dot(r, r) / (2.0 * 52.0 * 52.0));
  d -= 8.0 * s * g * sgn;
  return d;
}
vec3 cover(sampler2D t, vec2 s, vec2 p){ vec2 c = uRect.xy + uRect.zw * 0.5; float sc = max(uRect.z / s.x, uRect.w / s.y) * uZoom; vec2 uv = (p - c) / (sc * s) + 0.5 + uPar; uv = abs(mod(uv + 1.0, 2.0) - 1.0); return texture2D(t, clamp(uv, 0.001, 0.999)).rgb; }
void main(){
  vec2 p = vec2(uQ.x + vUv.x * uQ.z, uQ.y + (1.0 - vUv.y) * uQ.w);
  if (p.y < uVis.x || p.y > uVis.y) discard;
  float d = liquid(p, shape(p));
  float a = 1.0 - smoothstep(-0.5, 0.75, d);
  if (a < 0.01) discard;
  vec3 cs = vec3(0.0), cb = vec3(0.0);
  if (uBlur < 0.999) cs = uMix > 0.999 ? cover(uT1, uS1, p) : mix(cover(uT0, uS0, p), cover(uT1, uS1, p), uMix);
  if (uBlur > 0.001) cb = uMix > 0.999 ? cover(uB1, uS1, p) : mix(cover(uB0, uS0, p), cover(uB1, uS1, p), uMix);
  vec3 col = mix(cs, cb, uBlur);
  vec2 n = (p - (uRect.xy + uRect.zw * 0.5)) / (uRect.zw * 0.5); col *= 1.0 - 0.14 * dot(n, n);
  col *= 1.0 - uDim; col = mix(col, uTint, uTintA);
  a *= smoothstep(uVis.x, uVis.x + uVisF + 0.001, p.y) * (1.0 - smoothstep(uVis.y - uVisF - 0.001, uVis.y, p.y));
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`

export const THUMB_FS = `varying vec2 vUv; uniform sampler2D uT; uniform vec2 uS; uniform vec2 uSize; uniform float uRad; uniform float uA; uniform vec2 uCut; // uCut: how much of the top and of the bottom is outside a scroll area (0 0 = all of it shows)
void main(){ vec2 p = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y); if (p.y < uCut.x || p.y > uSize.y - uCut.y) discard; vec2 q = abs(p - uSize * 0.5) - uSize * 0.5 + uRad; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
  float a = 1.0 - smoothstep(-0.5, 0.75, d); if (a < 0.01) discard; float sc = max(uSize.x / uS.x, uSize.y / uS.y); vec2 uv = (p - uSize * 0.5) / (sc * uS) + 0.5;
  vec4 px = texture2D(uT, clamp(uv, 0.001, 0.999)); gl_FragColor = vec4(px.rgb, px.a * a * uA); // (a logo is see-through round its shape)
  #include <colorspace_fragment>
}`

Object.assign(G, { mkTex, wallOn })
/* the wallpaper the app's settings file names is the one shown (a new window, another browser, a reinstall: the choice is not kept only in one browser) */
function syncWall() {
  const S = st.settings
  if (Array.isArray(S.wallUploads) && S.wallUploads.length) st.uploads = S.wallUploads.slice(0, 12)
  if (S.wallUrl && S.wallUrl !== wall.url && !st.vid && wall.setting?.url !== S.wallUrl) setWall(S.wallUrl, true) // (a load already running makes this one wait its turn)
}
Object.assign(G, { syncWall })
