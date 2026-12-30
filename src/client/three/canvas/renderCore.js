import * as THREE from 'three'
import { refreshFavicon } from '../favicon.js'
import { MIR } from './bidi.js'
import { G, V } from './shared.js'

// everything the page starts and never stops by itself ends here when the page is closed
const LIFE = new AbortController()

window.addEventListener('pagehide', () => LIFE.abort(), { once: true })

export function every(fn, ms) {
  const id = setInterval(fn, ms)
  LIFE.signal.addEventListener('abort', () => clearInterval(id), { once: true })
  return id
}

/* =====================================================================
   Zod — a whole app UI drawn only with Three.js.
   * Immediate mode: build() redraws the scene from `st` + DATA on change,
     and every draw call also registers mouse/touch hit regions.
   * Always-animated 3D things (physics playground, particles, hero) live
     in their own groups and run every frame.
   ===================================================================== */
V.W = innerWidth
V.H = innerHeight

export const DPR = Math.min(window.devicePixelRatio || 1, 2)

export const snap = (v) => Math.round(v * DPR) / DPR

V.renderer = undefined

try {
  V.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
} catch (err) {
  const bz = document.getElementById('zboot')
  if (bz)
    bz.innerHTML =
      '<span>Zod needs WebGL</span><i style="height:auto;font:400 14px/1.4 Inter,Arial,sans-serif;max-width:420px;text-align:center">WebGL could not start. Turn on hardware acceleration in your browser settings, update your graphics driver, then reload.</i>'
  throw err
}

window.__zodUp = 1

V.renderer.domElement.addEventListener(
  'webglcontextlost',
  (e) => {
    e.preventDefault()
  },
  false,
)

V.renderer.domElement.addEventListener(
  'webglcontextrestored',
  () => {
    location.reload()
  },
  false,
)

V.renderer.setPixelRatio(DPR)

V.renderer.autoClear = false

V.renderer.localClippingEnabled = true

document.body.appendChild(V.renderer.domElement)

export const scene = new THREE.Scene()

export const ui = new THREE.Group(),
  fx = new THREE.Group(),
  pnl = new THREE.Group(), // depth layer 1: the panels that come forward (side panels, pop-ups) with the dimming behind them
  top = new THREE.Group() // depth layer 2: what is always in front of them (menus, hover, ripples)

scene.add(ui, fx, pnl, top)

/** The groups meshes are drawn into, by V.LAYER (0 = the page itself, 1 = panels, 2 = in front of the panels). */
export const LAYERS = [ui, pnl, top]

/* The camera looks at the page from CAM_D pixels away, off-axis, so that the plane z = 0 maps one to one to the screen pixels (just as the
   flat camera it replaces did): what sits at z = 0 is exactly where it was drawn, and what is nearer or farther moves with the pointer (depth.js). */
export const CAM_D = 1400

export const cam = new THREE.PerspectiveCamera(30, 1, 100, 4000)

cam.matrixAutoUpdate = false

/** Point the camera at the page (w by h pixels) from the middle, moved (ox, oy) pixels sideways: a parallax with the page's own plane held still. */
export function setCamView(w, h, ox = 0, oy = 0) {
  const k = cam.near / CAM_D
  cam.position.set(w / 2 + ox, -h / 2 - oy, CAM_D)
  cam.updateMatrix()
  cam.updateMatrixWorld(true)
  cam.projectionMatrix.makePerspective(
    (-w / 2 - ox) * k,
    (w / 2 - ox) * k,
    (h / 2 + oy) * k,
    (-h / 2 + oy) * k,
    cam.near,
    cam.far,
  )
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
}

setCamView(V.W, V.H)

/* ---------- the design system: one set of colours, radii and sizes, so every control looks like it belongs to the same app ---------- */
export const DS = {
  accent: '#e8b84a',
  ink: '#1f1f1e',
  surface: '#232322',
  surface2: '#2a2a28',
  raised: '#2d2d2b',
  line: '#33332f',
  lineStrong: '#454543',
  text: '#f1efe9',
  body: '#d3d1cb',
  mute: '#8c8a84',
  dim: '#6f6d68',
  danger: '#e5534b',
  success: '#4ec27a',
  warn: '#d99a1f',
  rBtn: 8,
  rCard: 12,
  rRow: 8,
  rIn: 8,
  hBtn: 30,
  hIn: 36,
}

export const SANS = '"Inter","Segoe UI","Helvetica Neue",Arial,sans-serif'

export const MONO = '"JetBrains Mono","SFMono-Regular",Consolas,"DejaVu Sans Mono",monospace'

export const LINE = '#2c2c2a'

export const COL = {
  body: '#d2d0ca',
  bold: '#f3f1ec',
  mute: '#a3a19b',
  link: '#8fb0ea',
  codeBg: '#2f2e2c',
  codeFg: '#dedcd6',
}

// the browser extension's side panel is this same page with ?panel=1: one narrow chat beside the page the person is on, with its own saved layout
V.PANEL = typeof location !== 'undefined' && new URLSearchParams(location.search).get('panel') === '1'
const storePrefix = () => `zod3.${V.PANEL ? 'panel.' : ''}`
export const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(`${storePrefix()}${k}`)
      return v == null ? d : JSON.parse(v)
    } catch (_e) {
      return d
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`${storePrefix()}${k}`, JSON.stringify(v))
    } catch (_e) {}
  },
}

/* ---------- theme: every colour literal goes through T() ---------- */
V.THEME = 'dark'
V.PAL = null
V.PALKEY = ''

const LIGHT = {
  '#1f1f1e': '#f6f5f1',
  '#1b1b1a': '#ebe9e3',
  '#232322': '#ffffff',
  '#222221': '#ffffff',
  '#262625': '#ffffff',
  '#252523': '#e4e2db',
  '#2d2c2a': '#dcdad2',
  '#2b2a28': '#e8e6df',
  '#1d1c1b': '#ebe9e3',
  '#2d2d2b': '#e2e0d9',
  '#2a2a28': '#e4e2db',
  '#313130': '#dcdad2',
  '#363634': '#dcdad2',
  '#33332f': '#e4e2db',
}

const hx = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]

export const toHex = (a) =>
  '#' +
  a
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

export const mixHex = (a, b, t) => {
  const x = hx(a),
    y = hx(b)
  return toHex(x.map((v, i) => v + (y[i] - v) * t))
}

export function toHsl(c) {
  const [r, g, b] = hx(c).map((v) => v / 255),
    mx_ = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx_ + mn) / 2,
    d = mx_ - mn
  let h = 0,
    s = 0
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1))
    h = mx_ === r ? ((g - b) / d) % 6 : mx_ === g ? (b - r) / d + 2 : (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, s, l]
}

export function hslHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12,
    a = s * Math.min(l, 1 - l),
    f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255])
}

const tcache = new Map()

function baseT(c) {
  if (V.THEME === 'dark') return c
  if (LIGHT[c]) return LIGHT[c]
  const [h, s, l0] = toHsl(c)
  if (s < 0.28 && l0 > 0.015 && l0 < 0.985) return hslHex(h, s, 1 - l0)
  return c
}

const ACC = {
  '#d97757': 'primary',
  '#c9a227': 'primary',
  '#e8b84a': 'primary',
  '#d4b106': 'primary',
  '#e0c24a': 'primary',
  '#4f86e8': 'secondary',
  '#3b82f6': 'secondary',
  '#8fb0ea': 'secondary',
  '#c084fc': 'accent',
  '#6c5ce0': 'accent',
  '#f472b6': 'accent',
}

let stopsKey = '',
  stops = []

function palStops() {
  const k = V.PALKEY + V.THEME
  if (k === stopsKey) return stops
  const P = V.PAL
  stopsKey = k
  stops =
    V.THEME === 'dark'
      ? [
          [0, P.b3],
          [0.1, P.b3],
          [0.13, P.b2],
          [0.17, P.b1],
          [0.5, mixHex(P.b1, P.content, 0.42)],
          [0.85, mixHex(P.b1, P.content, 0.9)],
          [1, P.content],
        ]
      : [
          [0, P.content],
          [0.3, mixHex(P.content, P.b1, 0.25)],
          [0.55, mixHex(P.content, P.b1, 0.55)],
          [0.84, P.b3],
          [0.9, P.b2],
          [0.96, P.b1],
          [1, P.b1],
        ]
  return stops
}

// The colours that mean something (a problem, a warning, done, information, a second accent) take the theme's own tone: the hue is the usual one turned
// a fifth of the way toward the theme's main colour (or the theme's own, when it names one: danger, warning, success, info), the saturation follows the
// theme's, and the lightness stays what the app drew, so a pale red text on a dark card is still pale and still red, now in the theme's key.
const SEM_BASE = { danger: 4, warning: 40, success: 145, info: 215 }
const turn = (h, to, t) => (h + (((((to - h) % 360) + 540) % 360) - 180) * t + 360) % 360
function family(h) {
  if (h <= 14 || h >= 345) return 'danger'
  if (h <= 60) return 'warning'
  if (h <= 170) return 'success'
  if (h <= 255) return 'info'
  return 'accent'
}
function recolor(v) {
  const P = V.PAL,
    [h, s, l] = toHsl(v),
    role = family(h),
    [ph, ps] = toHsl(P.primary),
    f = Math.max(0.6, Math.min(1.25, ps / 0.72))
  const own = P[role] ? toHsl(P[role]) : null
  const hue = own ? own[0] : role === 'accent' ? toHsl(P.accent)[0] : turn(SEM_BASE[role], ph, 0.2)
  return hslHex(hue, Math.max(0.3, Math.min(0.95, own ? (s + own[1]) / 2 : s * f)), l)
}

function remap(v, c) {
  if (c === '#000000' || c === '#ffffff') return c
  if (ACC[c]) return V.PAL[ACC[c]]
  const [, s, l] = toHsl(v)
  if (s >= 0.28 && l > 0.015 && l < 0.985) return recolor(v)
  const S = palStops()
  for (let i = 1; i < S.length; i++)
    if (l <= S[i][0]) return mixHex(S[i - 1][1], S[i][1], (l - S[i - 1][0]) / (S[i][0] - S[i - 1][0] || 1))
  return S[S.length - 1][1]
}

// '#ffffff' in the code means "the strongest ink / highlight" (hover text, a hover wash): in light mode that is near-black, so a hovered or selected
// row stays readable. '#fefefe' is real white (a knob, a tick or letters on a colour): it stays white in both modes.
const INK = '#1b1a18'
export function T(c) {
  if (typeof c !== 'string' || c[0] !== '#' || c.length !== 7) return c
  if (c === '#fefefe') return '#ffffff'
  if (c === '#ffffff' && V.THEME !== 'dark') return INK
  let v = tcache.get(c)
  if (v) return v
  v = baseT(c)
  if (V.PAL) v = remap(v, c)
  tcache.set(c, v)
  return v
}

export function setTheme(t) {
  V.THEME = t
  tcache.clear()
  stopsKey = ''
  document.body.style.background = T('#1d1c1b')
  V.renderer.setClearColor(new THREE.Color(T('#1d1c1b')))
  // the splash of the next start wears these three colours (index.html reads them before anything is drawn)
  store.set('splash', { paper: T('#1d1c1b'), ink: T('#f4f2ec'), ac: T('#e8b84a') })
  try {
    refreshFavicon()
  } catch (_e) {
    /* the icon is not ready yet */
  }
}

/* ---------- primitives ---------- */
let clipPl = null
V.order = 0
V.dry = false
V.regions = []
V.clip = [0, V.H]
V.cx = 1010
V.OX = 0
V.OY = 0
V.INS = { x: 8, y: 40, w: 100, h: 100 }

let clipFade = null

function fadeMat(mat) {
  if (!mat.isMeshBasicMaterial) return
  const f = clipFade.slice()
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFade = { value: new THREE.Vector3(f[0], f[1], f[2]) }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWY; uniform vec3 uFade;')
      .replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\nfloat sy = -vWY; gl_FragColor.a *= smoothstep(uFade.x, uFade.x + uFade.z, sy) * (1.0 - smoothstep(uFade.y - uFade.z, uFade.y, sy));',
      )
  }
  mat.customProgramCacheKey = () => 'fade'
  mat.needsUpdate = true
}

export function setClip(t, b, f) {
  t += V.PGY
  b += V.PGY
  V.clip = [t, b]
  clipFade = f ? [t, b >= V.H ? 100000 : b, f] : null
  clipPl =
    t <= 0 && b >= V.H
      ? null
      : [new THREE.Plane(new THREE.Vector3(0, 1, 0), b), new THREE.Plane(new THREE.Vector3(0, -1, 0), -t)]
}

V.SPLIT = false
V.LAYER = 0
V.FOCUS = 0
V.CPW = 0
V.PGY = 0

V.SVB = 1076
V.SBW = 420
V.SW = 0
V.RW = 0
V.MR = 0
V.VB = 1076
V.CW = 736
V.TW = 674
V.RPW = 317

let GPX = 0,
  GPY = 0
V.GA = 1
V.GS = 1
V.GDY = 0
V.NOHIT = false
V.NOSHIFT = false

export const SH = { value: new THREE.Vector4(0, 0, 0, 0) }
const SHZ = { value: new THREE.Vector4(0, 0, 0, 0) }
export const SHL = { value: 0 }

const MRU = { value: Array.from({ length: 5 }, () => new THREE.Vector4()) },
  MDU = { value: Array.from({ length: 5 }, () => new THREE.Vector2()) },
  MRZ = { value: Array.from({ length: 5 }, () => new THREE.Vector4()) }

const shiftHook = (ex, ccu) => (sh) => {
  sh.uniforms.uSh = ex ? SHZ : SH
  sh.uniforms.uShL = SHL
  sh.uniforms.uCC = ccu
  sh.uniforms.uMR = ex ? MRZ : MRU
  sh.uniforms.uMD = MDU
  sh.vertexShader = sh.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform vec4 uSh; uniform float uShL; uniform vec2 uCC; uniform vec4 uMR[5]; uniform vec2 uMD[5];',
    )
    .replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n{ float sy = uCC.y; float sx0 = uCC.x; bool inx = sx0 > uSh.x && sx0 < uSh.y; bool hh = uSh.w >= 0.0 ? (sy > uSh.z && sy < uShL) : (sy < uSh.z && sy > uShL); if (inx && hh) transformed.y -= uSh.w; for (int i = 0; i < 5; i++) { vec4 R = uMR[i]; if (R.z > 0.0 && sx0 > R.x && sx0 < R.x + R.z && sy > R.y && sy < R.y + R.w) { transformed.x += uMD[i].x; transformed.y -= uMD[i].y; } } }',
    )
}

export const add = (m) => {
  if (V.dry) return m
  m.renderOrder = V.order++
  m.material.depthTest = false
  if (clipPl) m.material.clippingPlanes = clipPl
  if (clipFade) fadeMat(m.material)
  if (!m.material.isShaderMaterial) {
    const prev = clipFade && m.material.isMeshBasicMaterial ? m.material.onBeforeCompile : null,
      ccu = { value: new THREE.Vector2() },
      hk = shiftHook(V.NOSHIFT, ccu)
    m.userData.ccu = ccu
    m.material.onBeforeCompile = (sh, rr) => {
      if (prev) prev(sh, rr)
      hk(sh)
    }
  }
  m.position.x += V.OX
  m.position.y -= V.OY + V.PGY
  if (V.GA !== 1) {
    const mt = m.material
    if (mt.uniforms?.uA) mt.uniforms.uA.value *= V.GA
    else if (mt.opacity !== undefined) mt.opacity *= V.GA
  }
  if (V.GS !== 1) {
    m.scale.set(V.GS, V.GS, 1)
    m.position.x = m.position.x * V.GS + GPX * (1 - V.GS)
    m.position.y = m.position.y * V.GS - GPY * (1 - V.GS)
  }
  if (V.GDY) m.position.y -= V.GDY
  if (m.userData.ccu) {
    let cxs = m.position.x,
      cys = -m.position.y
    if (m.geometry.type === 'ShapeGeometry') {
      const g = m.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      const bb = g.boundingBox
      cxs += (bb.min.x + bb.max.x) / 2
      cys -= (bb.min.y + bb.max.y) / 2
    }
    m.userData.ccu.value.set(cxs, cys)
  }
  if (MIR.on) {
    // a mirrored window: every piece keeps its shape and is put where the flipped layout has it (about the middle of the window)
    const g = m.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const bb = g.boundingBox
    m.position.x = innerWidth - m.position.x - (bb.min.x + bb.max.x) * (V.GS || 1)
  }
  const lay = V.LAYER || 0
  if (lay) m.layers.set(lay)
  LAYERS[lay].add(m)
  return m
}

export function withFx(o, fn) {
  const sv = [V.GA, V.GS, GPX, GPY, V.GDY]
  V.GA = sv[0] * (o.a == null ? 1 : o.a)
  V.GS = sv[1] * (o.s || 1)
  if (o.px != null) {
    GPX = o.px
    GPY = o.py
  }
  V.GDY = sv[4] + (o.dy || 0)
  fn()
  ;[V.GA, V.GS, GPX, GPY, V.GDY] = sv
}

export const AN = {}

export function anim(key, target, speed = 12) {
  const now = performance.now()
  let a = AN[key]
  if (!a) a = AN[key] = { v: target, t: target, sp: speed, n: now }
  const dt = Math.min(0.1, (now - a.n) / 1000)
  a.n = now
  a.t = target
  a.sp = speed
  if (dt > 0 && a.v !== target) {
    a.v += (target - a.v) * (1 - Math.exp(-speed * dt))
    if (Math.abs(target - a.v) < 0.002) a.v = target
  }
  return a.v
}

export function stepAnim(_dt) {
  let mv = false
  const now = performance.now()
  for (const k in AN) {
    const a = AN[k]
    if (a.v !== a.t) {
      if (Math.abs(a.t - a.v) < 0.002 || now - a.n > 250)
        a.v = a.t /* orphaned (no longer drawn): settle it instead of rebuilding forever */
      else mv = true
    }
  }
  return mv
}

export const ELB = (k) => (k >= 0.999 ? 1 : easeBack(G.clamp(k, 0, 1)))

export const easeBack = (k) => {
  const c = 1.45,
    u = k - 1
  return 1 + (c + 1) * u * u * u + c * u * u
}

export const GLOWT = { value: 0 }

const GLOW_FS = `varying vec2 vUv; uniform vec2 uS; uniform float uR, uK, uA; uniform float uT;
float sdb(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
void main(){ vec2 p=(vUv-.5)*uS*vec2(1.,-1.); float d=sdb(p, uS*.5-vec2(12.), uR); float t=atan(p.y,p.x)/6.2831853+uT; float s=fract(t);
 vec3 A=vec3(.62,.42,1.), B=vec3(1.,.62,.24), C=vec3(.36,.56,1.); vec3 col= s<.33?mix(A,B,s/.33): s<.66?mix(B,C,(s-.33)/.33):mix(C,A,(s-.66)/.34);
 float sweep=.3+.7*pow(.5+.5*cos(s*6.2831853),1.6); float border=smoothstep(2.2,0.,abs(d+.5)); float glow=d>0.?exp(-d/7.)*.55:exp(d/6.)*.22;
 float a=(border*.95+glow)*sweep*uK*uA; gl_FragColor=vec4(col,a); }`

V.GLOWN = 0

export function glowRing(x, y, w, h, r, k, a = 1) {
  if (V.dry || k < 0.02) return
  V.GLOWN++
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 24, h + 24),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      vertexShader:
        'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: GLOW_FS,
      uniforms: {
        uS: { value: new THREE.Vector2(w + 24, h + 24) },
        uR: { value: r },
        uK: { value: k },
        uA: { value: a },
        uT: GLOWT,
      },
    }),
  )
  m.position.set(x + w / 2, -(y + h / 2), 0)
  add(m)
}

export const SPS = {}

V.BUILDN = 0
