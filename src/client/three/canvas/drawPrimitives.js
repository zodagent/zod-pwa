import * as THREE from 'three'
import { flip, isRtl } from './bidi.js'
import { tr, trKnown } from './i18n.js'
import { AN, add, anim, COL, DPR, MONO, SANS, SPS, snap, T, TI } from './renderCore.js'
import { G, V } from './shared.js'

export function slidePill(grp, x, y, w, h, r, fill, stroke) {
  const key = `${grp}@${Math.round(y / 6)}`
  let e = SPS[key]
  if (!e || V.BUILDN - e.bn > 1) {
    ;['x', 'w', 'y', 'h'].forEach((q, i) => {
      AN[key + q] = { v: [x, w, y, h][i], t: [x, w, y, h][i], sp: 17, n: performance.now() }
    })
    e = SPS[key] = { bn: V.BUILDN }
  }
  e.bn = V.BUILDN
  const px = anim(`${key}x`, x, 17),
    pw = anim(`${key}w`, w, 17),
    py = anim(`${key}y`, y, 17),
    ph = anim(`${key}h`, h, 17),
    dx = x - px,
    str = Math.min(20, Math.abs(dx) * 0.3),
    sx = dx >= 0 ? px : px - str
  rect(sx, py, pw + str, ph, fill, { r: Math.min(r, ph / 2), stroke })
  return { px, pw }
}

const BLOB_FS = `varying vec2 vUv; uniform vec2 uOrg; uniform vec2 uSz; uniform vec4 uAn; uniform vec4 uM; uniform float uK; uniform float uTen; uniform float uRA; uniform float uRM; uniform vec3 uCol; uniform vec3 uEdge; uniform float uA; uniform float uEx; uniform float uTb;
float sdr(vec2 p, vec4 r, float rad){ vec2 c = r.xy + r.zw * 0.5; vec2 q = abs(p - c) - r.zw * 0.5 + rad; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad; }
float smn(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / max(k, 0.0001); return min(a, b) - h * h * k * 0.25; }
float sdSg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0); return length(pa - ba * h); }
void main(){ vec2 p = uOrg + vec2(vUv.x * uSz.x, (1.0 - vUv.y) * uSz.y); vec4 m = mix(uAn, uM, uK); float rm = mix(uRA, uRM, uK);
  float dA0 = sdr(p, uAn, uRA); float d = smn(dA0, sdr(p, m, rm), uTen); if (uTb > 0.0) d = smn(d, sdSg(p, uAn.xy + uAn.zw * 0.5, m.xy + m.zw * 0.5) - uTb, max(uTen, 14.0)); float a = 1.0 - smoothstep(-0.5, 0.75, d); if (uEx > 0.5 && dA0 < -0.8) discard;
  vec2 ps = p - vec2(0.0, 5.0); float sd = smn(sdr(ps, uAn, uRA), sdr(ps, m, rm), uTen); float sa = 0.0;
  if (a < 0.01 && sa < 0.01) discard;
  float rim = smoothstep(-1.6, -0.3, d); vec3 col = mix(uCol, uEdge, rim * 0.9); vec3 c = mix(vec3(0.0), col, a); float al = a + sa;
  gl_FragColor = vec4(c, al * uA);
  #include <colorspace_fragment>
}`

export function blob(an, mr, k, ten, ra, rm, col, edge, ex, tb) {
  if (V.dry) return
  const pad = 40,
    x0 = Math.min(an[0], mr[0]) - pad,
    y0 = Math.min(an[1], mr[1]) - pad,
    x1 = Math.max(an[0] + an[2], mr[0] + mr[2]) + pad,
    y1 = Math.max(an[1] + an[3], mr[1] + mr[3]) + pad,
    w = x1 - x0,
    h = y1 - y0
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      vertexShader:
        'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: BLOB_FS,
      uniforms: {
        uOrg: { value: new THREE.Vector2(x0, y0) },
        uSz: { value: new THREE.Vector2(w, h) },
        uAn: { value: new THREE.Vector4(...an) },
        uM: { value: new THREE.Vector4(...mr) },
        uK: { value: k },
        uTen: { value: ten },
        uRA: { value: ra },
        uRM: { value: rm },
        uCol: { value: new THREE.Color(T(col)) },
        uEdge: { value: new THREE.Color(T(edge)) },
        uA: { value: 1 },
        uEx: { value: ex ? 1 : 0 },
        uTb: { value: tb || 0 },
      },
    }),
  )
  m.position.set(x0 + w / 2, -(y0 + h / 2), 0)
  add(m)
}

export function recentAnchor(mx, my, maxD, maxAge) {
  const a = G.st.lastHit
  if (!a || performance.now() - a.t > (maxAge || 1500)) return null
  const d = Math.hypot(Math.max(a.x - mx, 0, mx - (a.x + a.w)), Math.max(a.y - my, 0, my - (a.y + a.h)))
  return d <= maxD ? [a.x, a.y, a.w, a.h] : null
}

V.menuSeq = 0

const PROF = { N: 0 }

export function ensureProf() {
  const N = Math.ceil(V.H / 4) + 2
  if (PROF.N === N) return
  if (PROF.tex) PROF.tex.dispose()
  PROF.N = N
  PROF.data = new Uint8Array(N * 4)
  PROF.tex = new THREE.DataTexture(PROF.data, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType)
  PROF.tex.minFilter = PROF.tex.magFilter = THREE.LinearFilter
  PROF.tex.generateMipmaps = false
  PROF.tex.needsUpdate = true
  PROF.L = new Float32Array(N)
  PROF.R = new Float32Array(N)
  PROF.tL = new Float32Array(N)
  PROF.tR = new Float32Array(N)
  G.wallMat.uniforms.uProf.value = PROF.tex
  G.wallMat.uniforms.uProfH.value = N * 4
}

export function computeGaps() {
  const out = []
  return out
}

function flareGeo(r, sx, dy) {
  const key = `f|${r}|${sx}|${dy}`
  let g = GCACHE.get(key)
  if (!g) {
    // the corner patch that flares a label out of its edge: straight along the edge and along the label, a curve bowing back toward the corner
    const sh = new THREE.Shape()
    sh.moveTo(0, -dy * r)
    sh.lineTo(0, 0)
    sh.lineTo(sx * r, 0)
    // a true circular fillet (centre one radius away on both sides), so the inner corner is as round as the outer one
    const cx = sx * r,
      cy = -dy * r,
      a0 = Math.atan2(0 - cy, sx * r - cx),
      a1 = Math.atan2(-dy * r - cy, 0 - cx),
      da = ((a1 - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    sh.absarc(cx, cy, r, a0, a1, da < 0)
    g = new THREE.ShapeGeometry(sh, 24)
    g.userData.cached = true
    g.computeBoundingBox()
    g.computeBoundingSphere()
    GCACHE.set(key, g)
  }
  return g
}

/** A label that comes out of an edge: rounded on the free end, square where it meets the edge, and flared outward along the edge with
 * soft curves (side 'l' = the edge is on its left). */
export function tipFlat(tr, k, col, side = 'l', lim = null, radius = 16) {
  if (k < 0.03) return
  const w = Math.round(tr[2] * G.clamp(k, 0, 1)),
    x = side === 'l' ? tr[0] : tr[0] + tr[2] - w
  const rr = Math.min(radius, tr[3] / 2, tr[2] / 2 + 8)
  // the body is a fully rounded shape that runs on under the edge it grows from (same colour, so only the free end shows rounded)
  rect(side === 'l' ? x - rr : x, tr[1], w + rr, tr[3], col, { r: rr })
  if (V.dry) return
  const r = Math.round(Math.min(18, radius) * G.clamp(k, 0, 1)),
    ex = side === 'l' ? x : x + w,
    sx = side === 'l' ? 1 : -1
  if (r < 2) return
  for (const dy of [-1, 1]) {
    // when the edge it grows from is short (the navigator panel), a flare never reaches past its ends
    const room = lim ? (dy < 0 ? tr[1] - lim[0] : lim[1] - (tr[1] + tr[3])) : r
    if (room < r) continue
    const m = new THREE.Mesh(flareGeo(r, sx, dy), mat(col))
    m.position.set(ex, -(dy < 0 ? tr[1] : tr[1] + tr[3]), 0)
    add(m)
  }
}

export function drawHoverBlob() {
  return
}

export function drawRipples() {
  const now = performance.now()
  G.st.rip = G.st.rip.filter((r) => now - r.t < 520)
  G.st.rip.forEach((r) => {
    const k = (now - r.t) / 520,
      e = 1 - (1 - k) ** 3,
      m = new THREE.Mesh(new THREE.RingGeometry(4 + e * 30, 5.6 + e * 30, 40), mat('#ffffff', 0.3 * (1 - k)))
    m.position.set(r.x, -r.y, 0)
    add(m)
  })
}

export const GCACHE = new Map()

// New text fades in, very fast and smooth: a line that has not been drawn before rises from nothing to full in about a tenth of a second. While the
// chat is being scrolled it is not faded (lines coming into view would flicker); it only marks text as seen.
const BORN = new Map()
const FADE_MS = 110
function fadeIn(key, mesh) {
  if (!mesh || V.noFade) return // text being typed or streamed changes every moment: each change is new, and fading it in each time made it flicker
  const now = performance.now()
  let t0 = BORN.get(key)
  if (t0 === undefined) {
    if (BORN.size > 8000) BORN.clear()
    t0 = now - 250 < (G.st.scrollT || 0) ? now - FADE_MS : now
    BORN.set(key, t0)
  }
  const a = (now - t0) / FADE_MS
  if (a < 1) {
    mesh.material.opacity *= Math.max(0.02, a)
    G.st.dirty = true
  }
}

function rrGeo(w, h, r) {
  const k = `r|${w}|${h}|${r}`
  let g = GCACHE.get(k)
  if (!g) {
    g = new THREE.ShapeGeometry(rrShape(0, 0, w, h, r), 8)
    g.userData.cached = true
    g.computeBoundingBox()
    g.computeBoundingSphere()
    GCACHE.set(k, g)
  }
  return g
}

function rrShape(x, y, w, h, r) {
  const s = new THREE.Shape()
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  const Y = -y
  s.moveTo(x + r, Y)
  s.lineTo(x + w - r, Y)
  s.quadraticCurveTo(x + w, Y, x + w, Y - r)
  s.lineTo(x + w, Y - h + r)
  s.quadraticCurveTo(x + w, Y - h, x + w - r, Y - h)
  s.lineTo(x + r, Y - h)
  s.quadraticCurveTo(x, Y - h, x, Y - h + r)
  s.lineTo(x, Y - r)
  s.quadraticCurveTo(x, Y, x + r, Y)
  return s
}

const mat = (c, o = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(T(c)), transparent: true, opacity: o, side: THREE.DoubleSide })

/** A filled polygon, with the corners as [x, y] pairs. */
export function poly(pts, color, opacity = 1) {
  if (V.dry) return
  const sh = new THREE.Shape()
  pts.forEach(([x, y], i) => {
    if (i) sh.lineTo(x, -y)
    else sh.moveTo(x, -y)
  })
  sh.closePath()
  add(new THREE.Mesh(new THREE.ShapeGeometry(sh), mat(color, opacity)))
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {string} color
 * @param {{ r?: number, stroke?: string, sw?: number, opacity?: number }} [o]
 */
export function rect(x, y, w, h, color, { r = 0, stroke, sw = 1, opacity = 1 } = {}) {
  if (V.dry) return
  const x1 = snap(x + w),
    y1 = snap(y + h)
  x = snap(x)
  y = snap(y)
  w = x1 - x
  h = y1 - y
  let sm = null
  if (stroke) {
    sm = new THREE.Mesh(rrGeo(w + 2 * sw, h + 2 * sw, r + sw), mat(stroke))
    sm.position.set(x - sw, -(y - sw), 0)
    add(sm)
  }
  const rm = new THREE.Mesh(rrGeo(w, h, r), mat(color, opacity))
  rm.position.set(x, -y, 0)
  rm.userData.sm = sm
  return add(rm)
}

/**
 * The mark behind found text: a soft pill in the theme's primary colour (the colour the app's accent becomes in every theme) with a thin line
 * under it, so a match stands out without hiding the letters. `cy` is the middle of the line of text, `size` its font size.
 */
export function markRect(x, cy, w, size) {
  const h = Math.round(size + 8),
    y = cy - h / 2
  rect(x - 2, y, w + 4, h, '#e8b84a', { r: 5, opacity: 0.28 })
  rect(x - 2, y + h - 3, w + 4, 2, '#e8b84a', { r: 1, opacity: 0.95 })
}

export function disc(x, y, r, color, opacity = 1) {
  if (V.dry) return
  const dk = `d|${r}`
  let dg = GCACHE.get(dk)
  if (!dg) {
    dg = new THREE.CircleGeometry(r, 28)
    dg.userData.cached = true
    GCACHE.set(dk, dg)
  }
  const m = new THREE.Mesh(dg, mat(color, opacity))
  m.position.set(x, -y, 0)
  add(m)
}

V.OCC = []

export function occAdd(x, y, w, h) {
  if (V.dry) return
  x += V.OX
  y += V.OY + V.PGY
  if (y + h < V.clip[0] || y > V.clip[1]) return
  V.OCC.push([x, y, w, h])
}

export function sbar(x, y0, vh, th, frac, key, color = '#8c8a84') {
  // the sidebar's scrollbar exists only while the pointer is over it (or it is moving), and fades in and out
  const recent = G.st.scrollT && performance.now() - G.st.scrollT < 900,
    a = anim(`sbv${key}`, key === 'side' ? (G.st.mouse[0] < V.SBW || recent ? 1 : 0) : recent ? 1 : 0.4, 7),
    w = 3,
    ty = Math.round(y0 + G.clamp(frac, 0, 1) * (vh - th))
  rect(Math.round(x - w / 2), ty, w, th, color, { r: 1.5, opacity: (color === '#8c8a84' ? 0.55 : 0.9) * a }) // `color`: the sidebar's is the primary colour, so it is easy to see
  occAdd(x - 6, ty, 12, th)
}

/* the app's own fonts (Inter and JetBrains Mono, both SIL OFL, in assets/fonts): loaded once, then every piece of text is drawn again with them */
{
  /** @type {[string, string, FontFaceDescriptors][]} */
  const faces = [
    ['Inter', './fonts/InterVariable.woff2', { weight: '100 900' }],
    ['JetBrains Mono', './fonts/JetBrainsMono-Regular.woff2', { weight: '400' }],
    ['JetBrains Mono', './fonts/JetBrainsMono-Medium.woff2', { weight: '500' }],
    ['JetBrains Mono', './fonts/JetBrainsMono-Bold.woff2', { weight: '700' }],
  ]
  Promise.all(faces.map(([n, u, d]) => new FontFace(n, `url(${u})`, d).load()))
    .then((list) => {
      list.forEach((f) => {
        document.fonts.add(f)
      })
      TC.forEach((t) => {
        t.dispose()
      })
      TC.clear()
      MWC.clear()
      G.WRC.clear()
      G.dirty()
    })
    .catch(() => {
      /* the system fonts stay: nothing breaks */
    })
}

const TC = new Map()

export function plane(key, w, h, draw, x, y) {
  if (V.dry) return null
  const pw = Math.ceil(w * DPR),
    ph = Math.ceil(h * DPR)
  const k = `${key}|${DPR}|${V.THEME}|${V.PALKEY}`
  let t = TC.get(k)
  if (t) {
    TC.delete(k)
    TC.set(k, t)
  } /* LRU: keep textures in use at the young end */
  if (!t) {
    const c = document.createElement('canvas')
    c.width = pw
    c.height = ph
    const g = c.getContext('2d')
    g.scale(DPR, DPR)
    g.textRendering = 'optimizeLegibility' // hinted glyphs: geometricPrecision made small text soft
    draw(g)
    t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.generateMipmaps = false
    t.minFilter = t.magFilter = THREE.LinearFilter
    TC.set(k, t)
    if (TC.size > 3000) {
      const first = TC.keys().next().value
      TC.get(first).dispose()
      TC.delete(first)
    }
  }
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(pw / DPR, ph / DPR),
    new THREE.MeshBasicMaterial({ map: t, transparent: true }),
  )
  m.position.set(snap(x) + pw / DPR / 2, -(snap(y) + ph / DPR / 2), 0)
  return add(m)
}

export const meas = document.createElement('canvas').getContext('2d')

export const font = (s, w, f) => `${w} ${s}px ${f}`

const MWC = new Map()

/** @param {string} str @param {number} size @param {number | string} [weight] @param {string} [fam] */
export const mw = (str, size, weight = 400, fam = SANS) => mwr(trKnown(str), size, weight, fam)
/** the width of a text exactly as it is (no translation): what the person typed, a name */
/** @param {string} str @param {number} size @param {number | string} [weight] @param {string} [fam] */
export const mwr = (str, size, weight = 400, fam = SANS) => {
  const k = `${size}|${weight}|${fam}|${str}`
  let v = MWC.get(k)
  if (v !== undefined) return v
  meas.font = font(size, weight, fam)
  v = meas.measureText(str).width
  if (MWC.size > 20000) MWC.clear()
  MWC.set(k, v)
  return v
}

export const midY = (h) => Math.round((h * DPR) / 2) / DPR

/* every "Loading…" style label gets the same braille spinner in front of it, wherever it is drawn */
export const LDRE =
  /^(Loading|Checking|Connecting|Reading|Restoring|Compacting|Looking|Updating|Restarting|Starting|Please wait|Searching|Working|Sending|Installing|Saving|Setting|Reloading|Listening)\b.*…$|^running…$/

/** Every piece of text drawn this frame (where it is, and how wide its first n characters are): the person can select it (selectText.js). */
export const TR = []
export function noteText(s, x, y, h, m, rtl = false) {
  if (V.dry || !s || V.GA < 0.5) return
  const ay = y + V.OY + V.PGY
  if (ay + h / 2 < V.clip[0] || ay - h / 2 > V.clip[1] || ay < -h || ay > V.H + h) return
  TR.push({ s, x: x + V.OX, y: ay, h, m, rtl })
}

/** how the person's own words in a message bubble are drawn: never translated */
export const USER_INK = { size: 15, color: '#ecebe5', raw: 1 }

export function text(str, x, y, o = {}) {
  if (!o.nb && !V.dry && typeof str === 'string' && LDRE.test(str)) {
    const sz = o.size || 14.5,
      al = o.align || 'l',
      tw0 = mw(str, sz, o.weight || 400, o.fam || SANS),
      gx = al === 'l' ? x : al === 'r' ? x - tw0 - 14 : x - tw0 / 2 - 14
    text(G.brl('orbit'), gx, y, {
      size: sz,
      color: o.color,
      fam: MONO,
      nb: 1,
    })
    G.st.dirty = true
    return text(str, al === 'l' ? x + 16 : x, y, { ...o, nb: 1 }) + (al === 'l' ? 16 : 0)
  }
  if (!o.raw) str = tr(str) // the label in the window's language (a chat, a file name, what was typed is drawn with raw: 1)
  const { size = 14.5, color = '#d3d1cb', weight = 400, fam = SANS, align = 'l' } = o
  const tw = mw(str, size, weight, fam)
  if (V.dry || !str) return tw
  const w = Math.ceil(tw) + 3,
    h = Math.ceil(size * 1.6)
  const x0 = align === 'l' ? x : align === 'r' ? x - w + 2 : x - w / 2
  // off-screen text is not built: a 400 kB reply is ~4,400 lines and each line became a mesh on every frame (measured: 9,000 meshes a frame, twice a frame)
  // the width is still returned so the layout (c, chatTotal, hit rows) is unchanged
  if (!V.dry && !o.clipOK) {
    const ay = y + V.OY + V.PGY
    if (ay + h / 2 < V.clip[0] || ay - h / 2 > V.clip[1]) return tw
  }
  const rtl = isRtl(str) // an Arabic or Hebrew string is put in reading order by the canvas once it is told the direction
  noteText(String(str), x0 + 1, y, h, (n) => mw(String(str).slice(0, n), size, weight, fam), flip(rtl))
  if (window.__zdbg) window.__zdbg.push([String(str), x0 + V.OX, y + V.OY + V.PGY, size, w, V.clip[0], V.clip[1]])
  const tm = plane(
    `t|${str}|${size}|${weight}|${fam}|${color}${rtl ? '|rtl' : ''}`,
    w,
    h,
    (g) => {
      g.font = font(size, weight, fam)
      g.fillStyle = TI(color)
      g.textBaseline = 'middle'
      g.textAlign = 'left'
      g.direction = rtl ? 'rtl' : 'ltr'
      g.fillText(str, 1, midY(h))
    },
    x0,
    y - h / 2,
  )
  if (o.opacity != null && tm) tm.material.opacity *= o.opacity
  if (!o.nofade) fadeIn(`t|${str}|${size}|${weight}|${fam}|${color}${rtl ? '|rtl' : ''}`, tm)
  occAdd(x0, y - h / 2, w, h)
  return tw
}

export function runs(list, x, y, size = 15, fam = SANS, rtl = false) {
  const parts = list.map((p) => (typeof p === 'string' ? { t: p } : { ...p }))
  if (rtl) parts.reverse() // a right-to-left line reads from its right: the first run is the rightmost
  const wt = (p) => (p.k === 'b' ? 600 : p.k === 'i' ? 'italic 400' : 400)
  let total = 0
  parts.forEach((p) => {
    const mono = p.k === 'code'
    p.w = mw(p.t, mono ? size - 1.5 : size, wt(p), mono ? MONO : fam) + (mono ? 12 : 0)
    total += p.w
  })
  if (V.dry) return total
  const h = Math.ceil(size * 1.8),
    w = Math.ceil(total) + 4
  // a line above or below the chat's clip is not built: one 400 kB reply is ~4,400 lines and each was a plane + texture on every frame
  {
    const ay = y + V.OY + V.PGY
    if (ay + h / 2 < V.clip[0] || ay - h / 2 > V.clip[1]) return total
  }
  noteText(
    (rtl ? [...parts].reverse() : parts).map((p) => p.t).join(''),
    x + 1,
    y,
    h,
    (n) => {
      let left = n,
        sum = 0
      for (const p of parts) {
        if (left <= 0) break
        const mono = p.k === 'code',
          take = Math.min(left, p.t.length)
        sum +=
          take >= p.t.length
            ? p.w
            : mw(p.t.slice(0, take), mono ? size - 1.5 : size, wt(p), mono ? MONO : fam) + (mono ? 6 : 0)
        left -= take
      }
      return sum
    },
    flip(rtl),
  )
  const rm = plane(
    `r|${JSON.stringify(list)}${size}${fam}${rtl ? '|rtl' : ''}`,
    w,
    h,
    (g) => {
      let c = 1
      g.textBaseline = 'middle'
      g.textAlign = 'left'
      g.direction = rtl ? 'rtl' : 'ltr'
      parts.forEach((p) => {
        const mono = p.k === 'code'
        g.font = font(mono ? size - 1.5 : size, wt(p), mono ? MONO : fam)
        if (mono) {
          g.fillStyle = T(COL.codeBg)
          g.beginPath()
          g.roundRect(c, h / 2 - size * 0.62, p.w, size * 1.24, 4)
          g.fill()
          g.fillStyle = T(COL.codeFg)
          g.fillText(p.t, c + 6, midY(h))
        } else {
          g.fillStyle = TI(p.k === 'b' ? COL.bold : p.k === 'link' ? COL.link : COL.body)
          g.fillText(p.t, c, midY(h))
          if (p.k === 'link') g.fillRect(c, h / 2 + size * 0.62, p.w, 1)
        }
        c += p.w
      })
    },
    x,
    y - h / 2,
  )
  fadeIn(`r|${JSON.stringify(list)}${size}${fam}${rtl ? '|rtl' : ''}`, rm)
  return total
}
