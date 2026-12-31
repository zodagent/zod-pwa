import * as THREE from 'three'
import { COLOURS } from '../../../shared/colour-names.js'
import { THEME_SENTENCES } from '../../../shared/theme-sentences.js'
import { splashOf } from '../lookColours.js'
import { dirty, st } from './appState.js'
import { mirX } from './bidi.js'
import { autoTheme } from './chatActions.js'
import { hslHex, scene, setTheme, store, T, toHex, toHsl } from './renderCore.js'
import { G, V } from './shared.js'
import { WALL_FS, WALL_VS, wall, wallOn } from './wallpaper.js'

function makeWallMat() {
  const v2 = () => ({ value: new THREE.Vector2(1, 1) }),
    v4 = () => ({ value: new THREE.Vector4() })
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    vertexShader: WALL_VS,
    fragmentShader: WALL_FS,
    uniforms: {
      uT0: { value: null },
      uT1: { value: null },
      uB0: { value: null },
      uB1: { value: null },
      uBlur: { value: 0 },
      uMix: { value: 1 },
      uS0: v2(),
      uS1: v2(),
      uRes: v2(),
      uRect: v4(),
      uClip: v4(),
      uRad: { value: 14 },
      uDim: { value: 0 },
      uPar: v2(),
      uTint: { value: new THREE.Color() },
      uTintA: { value: 0 },
      uZoom: { value: 1.06 },
      uVis: { value: new THREE.Vector2(0, 100000) },
      uVisF: { value: 0 },
      uN0: v4(),
      uN1: v4(),
      uN2: v4(),
      uN3: v4(),
      uN4: v4(),
      uN5: v4(),
      uN6: v4(),
      uN7: v4(),
      uN8: v4(),
      uNR: { value: 16 },
      uMouse: v2(),
      uMA: { value: 0 },
      uWT: { value: 0 },
      uAmb: { value: 0 },
      uLB: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
      uLS: { value: [0, 0, 0, 0, 0, 0] },
      uQ: v4(),
      uProf: { value: null },
      uProfH: { value: 1 },
      uPL: { value: 0 },
      uPR: { value: 0 },
      uPE: { value: 0 },
      uAR: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uAQ: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    },
  })
}

export const wallMat = makeWallMat()

export const bgMat = makeWallMat(),
  bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bgMat)

export const wallMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), wallMat)
wallMesh.renderOrder = -20
wallMesh.frustumCulled = false
wallMesh.visible = false
scene.add(wallMesh)

bgMesh.renderOrder = -40

bgMesh.frustumCulled = false

bgMesh.visible = false

scene.add(bgMesh)

/* ---------- 32 colour themes (daisyUI-style) + wallpaper theme ---------- */
const DAISY = {}
// the built-in themes are sentences (shared/theme-sentences.js); their palettes are made below, once the words table exists
export const THEME_NAMES = [...THEME_SENTENCES]

// A theme Zod made in a chat: eight colours and a mode, kept in the settings, offered as "Custom".
const HEX = /^#[0-9a-f]{6}$/i
const KEYS = ['b1', 'b2', 'b3', 'content', 'primary', 'secondary', 'accent']
const EXTRA = ['danger', 'warning', 'success', 'info'] // optional: the tone of a problem, a warning, done and information
function setCustomTheme(t) {
  if (!t || !['dark', 'light'].includes(t.mode) || !KEYS.every((k) => HEX.test(String(t[k])))) return false
  DAISY.custom = {
    mode: t.mode,
    ...Object.fromEntries(KEYS.map((k) => [k, String(t[k]).toLowerCase()])),
    ...Object.fromEntries(EXTRA.filter((k) => HEX.test(String(t[k]))).map((k) => [k, String(t[k]).toLowerCase()])),
  }
  if (!THEME_NAMES.includes('custom')) THEME_NAMES.push('custom')
  return true
}
// Called with every finished reply: a ```theme block of JSON in it becomes the Custom theme and is switched on.
G.themeFromChat = (text) => {
  const m = /```theme\s*([\s\S]*?)```/.exec(String(text || ''))
  if (!m) return
  let t
  try {
    t = JSON.parse(m[1])
  } catch {
    return
  }
  if (!setCustomTheme(t)) return
  st.settings.customTheme = DAISY.custom
  st.settings.cTheme = 'custom'
  V.persist()
  applyLook()
  dirty()
}

// Every theme is made by the decision model (the harness is built on it): "which of these colours does this phrase (or picture) evoke?" gives the
// stripes, and the same request asks whether the interface is dark or light and which colour is its main, second and accent one. There is no word table
// and no rule behind it: with no decision model there is no new theme, and the window says so. A built-in theme is a sentence, asked once and kept.
const hexOfName = Object.fromEntries(COLOURS.map(([n, h]) => [n, h]))
const NEUTRAL = ['black', 'white', 'grey', 'sand', 'brown']

/** One request to the decision model for a phrase (and the colours of a picture): { ok, model, stripes, mode, roles } or { ok: false, error }. */
G.askColours = (words, picture = '') =>
  fetch(`/api/colors?words=${encodeURIComponent(words)}${picture ? `&picture=${encodeURIComponent(picture)}` : ''}`)
    .then((r) => r.json())
    .catch(() => ({ ok: false, error: 'I could not reach my server' }))

/** Turn h2 and h3 away from h1 (and each other) so the three colours are plainly three. */
function spread(h1, h2, h3) {
  const away = (h, from, min) => {
    const d = ((h - from + 540) % 360) - 180
    return Math.abs(d) >= min ? h : (from + (d < 0 ? -min : min) + 360) % 360
  }
  const b = away(h2, h1, 40)
  return [h1, b, away(away(h3, h1, 40), b, 40)]
}

function paletteFromHues(h1, h2_, h3_, light, vivid, tint) {
  const [, h2, h3] = spread(h1, h2_, h3_)
  // the problem, warning, done and information colours are the usual hues turned a fifth toward the main colour
  const turn = (h, t) => (h + (((((t - h) % 360) + 540) % 360) - 180) * 0.2 + 360) % 360
  const sem = (h, l) => hslHex(turn(h, h1), Math.min(0.9, vivid * 0.95), l)
  const extras = light
    ? { danger: sem(4, 0.46), warning: sem(38, 0.44), success: sem(145, 0.36), info: sem(212, 0.46) }
    : { danger: sem(4, 0.64), warning: sem(40, 0.62), success: sem(145, 0.58), info: sem(212, 0.66) }
  return light
    ? {
        mode: 'light',
        b1: hslHex(h1, tint * 0.8, 0.965),
        b2: hslHex(h1, tint * 0.85, 0.925),
        b3: hslHex(h1, tint * 0.9, 0.87),
        content: hslHex(h1, tint, 0.14),
        primary: hslHex(h1, vivid, 0.46),
        secondary: hslHex(h2, vivid * 0.9, 0.46),
        accent: hslHex(h3, vivid * 0.9, 0.44),
        ...extras,
      }
    : {
        mode: 'dark',
        b1: hslHex(h1, tint * 1.15, 0.085),
        b2: hslHex(h1, tint * 1.15, 0.12),
        b3: hslHex(h1, tint * 1.15, 0.16),
        content: hslHex(h1, tint * 0.6, 0.9),
        primary: hslHex(h1, vivid, 0.62),
        secondary: hslHex(h2, vivid * 0.9, 0.64),
        accent: hslHex(h3, vivid * 0.9, 0.62),
        ...extras,
      }
}

/** The theme the model's answer makes: its main, second and accent colours (the stripes the person picked win), and its dark or light (always the model's). */
G.colourPalette = (answer, picks = []) => {
  const named = (n) =>
      answer.stripes.find((s) => s.name === n) || (hexOfName[n] ? { name: n, hex: hexOfName[n], p: 0 } : null),
    asked = ['main', 'second', 'accent'].map((k) => named(answer.roles?.[k])).filter(Boolean),
    chosen = picks.length
      ? picks
      : asked.length
        ? asked
        : answer.stripes.filter((s) => !NEUTRAL.includes(s.name)).slice(0, 3),
    [a, b = a, c = b] = chosen.length ? chosen : [{ name: 'grey', hex: '#8a8d93' }],
    hue = (x) => toHsl(x.hex)[0],
    sat = (x) => Math.max(0.45, Math.min(0.95, toHsl(x.hex)[1]))
  return paletteFromHues(
    hue(a),
    hue(b),
    hue(c),
    answer.mode === 'light',
    (sat(a) + sat(b) + sat(c)) / 3,
    NEUTRAL.includes(a.name) ? 0.04 : 0.22,
  )
}

/** Make a palette the Custom theme and switch it on (kept in the settings). */
function useCustom(pal) {
  if (!setCustomTheme(pal)) return false
  st.settings.customTheme = DAISY.custom
  st.settings.cTheme = 'custom'
  V.persist()
  applyLook()
  dirty()
  return true
}
G.themeFromColors = (words, answer, picks = []) => {
  st.settings.themeWords = String(words || '')
  return useCustom(G.colourPalette(answer, picks)) ? DAISY.custom : null
}
// the colours found in the wallpaper, in words for the decision model: "teal 40%, black 30%…"
G.pictureColours = () => (wall.pal?.shares || []).map((s) => `${s.name} ${Math.round(s.p * 100)}%`).join(', ')

// The built-in themes (sentences): a palette is made by the model the first time it is wanted and kept in the settings, so it is asked once.
const asking = new Map()
function loadKept() {
  for (const [k, v] of Object.entries(st.settings.themeKept || {}))
    if (THEME_SENTENCES.includes(k) && !DAISY[k]) DAISY[k] = v
}
/** Has the model made this built-in theme? Asks it (once at a time) when not. Resolves { ok, error? }. */
G.themeEnsure = (name) => {
  loadKept()
  if (DAISY[name]) return Promise.resolve({ ok: true })
  if (!asking.has(name))
    asking.set(
      name,
      G.askColours(name).then((j) => {
        asking.delete(name)
        if (!j.ok) return j
        DAISY[name] = G.colourPalette(j)
        st.settings.themeKept = { ...(st.settings.themeKept || {}), [name]: DAISY[name] }
        V.persist()
        dirty()
        return { ok: true }
      }),
    )
  return asking.get(name)
}
G.themeByName = async (name) => {
  const r = await G.themeEnsure(name)
  if (!r.ok) return r
  st.settings.cTheme = name
  V.persist()
  applyLook()
  dirty()
  return r
}
// The colours of the look in use: the built-in or custom theme chosen, else Zod's own (dark, light, or the system's).
G.themePalette = () => {
  const c = st.settings.cTheme
  if (c && c !== 'zod' && DAISY[c]) return DAISY[c]
  const m =
      st.settings.theme === 'light' || (st.settings.theme === 'auto' && autoTheme() === 'light') ? 'light' : 'dark',
    o = OWN[m]
  return { mode: m, b1: o[0], b2: o[4], b3: o[4], content: o[1], primary: o[2][0], secondary: o[2][1], accent: o[2][2] }
}

// How a theme looks as a picker tile: its page colour, its text colour, three accent dots, and whether it is dark or light.
const OWN = {
  dark: ['#1d1c1b', '#efede7', ['#e8b84a', '#8c8a84', '#c9a227'], 'dark', '#262625'],
  light: ['#f6f5f1', '#2b2a28', ['#c9a227', '#8c8a84', '#e8b84a'], 'light', '#e9e7e1'],
  auto: ['#2a2927', '#efede7', ['#e8b84a', '#f6f5f1', '#8c8a84'], 'auto', '#34332f'],
}
export function themeSwatch(name) {
  const k = String(name).toLowerCase() === 'default' ? 'dark' : String(name).toLowerCase(),
    o = OWN[k]
  if (o) return { bg: o[0], fg: o[1], dots: o[2], mode: o[3], side: o[4] }
  const d = DAISY[k]
  return d ? { bg: d.b1, fg: d.content, dots: [d.primary, d.secondary, d.accent], mode: d.mode, side: d.b2 } : null
}

function paletteFrom(cv_) {
  const g = cv_.getContext('2d'),
    d = g.getImageData(0, 0, cv_.width, cv_.height).data,
    bins = Array.from({ length: 12 }, () => ({ w: 0, h: 0 }))
  let R = 0,
    G = 0,
    B = 0,
    n = 0
  /** @type {[string, number, number, number][]} */
  const near = COLOURS.map(([name, hex]) => [
      name,
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]),
    share = {}
  for (let i = 0; i < d.length; i += 4) {
    let best = 0,
      bd = 1e9
    for (let k = 0; k < near.length; k++) {
      const dd = (near[k][1] - d[i]) ** 2 + (near[k][2] - d[i + 1]) ** 2 + (near[k][3] - d[i + 2]) ** 2
      if (dd < bd) {
        bd = dd
        best = k
      }
    }
    share[near[best][0]] = (share[near[best][0]] || 0) + 1
    const c = toHex([d[i], d[i + 1], d[i + 2]]),
      [h, s, l] = toHsl(c)
    R += d[i]
    G += d[i + 1]
    B += d[i + 2]
    n++
    const w = s * (1 - Math.abs(2 * l - 1))
    if (w > 0.04) {
      const b = bins[Math.floor(h / 30) % 12]
      b.w += w
      b.h += h * w
    }
  }
  const [nh, ns0] = toHsl(toHex([R / n, G / n, B / n])),
    ns = Math.min(ns0, 0.2),
    top = bins
      .filter((b) => b.w > 0)
      .sort((a, b) => b.w - a.w)
      .map((b) => b.h / b.w)
  const ph = top[0] != null ? top[0] : nh,
    sh = top[1] != null ? top[1] : (ph + 150) % 360,
    ah = top[2] != null ? top[2] : (ph + 60) % 360
  const shares = Object.entries(share)
    .map(([name, c]) => ({ name, p: c / Math.max(1, d.length / 4) }))
    .sort((x, y) => y.p - x.p)
    .slice(0, 8)
  return {
    shares,
    dark: {
      mode: 'dark',
      b1: hslHex(nh, ns, 0.165),
      b2: hslHex(nh, ns, 0.125),
      b3: hslHex(nh, ns, 0.09),
      content: hslHex(nh, ns * 0.5, 0.9),
      primary: hslHex(ph, 0.7, 0.62),
      secondary: hslHex(sh, 0.6, 0.62),
      accent: hslHex(ah, 0.6, 0.65),
    },
    light: {
      mode: 'light',
      b1: hslHex(nh, ns * 0.6, 0.985),
      b2: hslHex(nh, ns * 0.6, 0.95),
      b3: hslHex(nh, ns * 0.6, 0.9),
      content: hslHex(nh, ns, 0.16),
      primary: hslHex(ph, 0.7, 0.45),
      secondary: hslHex(sh, 0.6, 0.45),
      accent: hslHex(ah, 0.6, 0.42),
    },
  }
}

/** A short fingerprint of a palette's colours: it changes whenever any of them does. */
function fingerprint(pal) {
  const t = JSON.stringify(pal)
  let h = 5381
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** The splash of the next start wears the look chosen in Settings (not the one a routine puts on while it is on). */
const keepSplash = (S) =>
  store.set('splash', splashOf(S.theme, (S.cTheme !== 'zod' && DAISY[S.cTheme]) || null, autoTheme()))

let customKey = ''
export function applyLook() {
  const S = st.settings
  const custom = JSON.stringify(S.customTheme || null) // a folder has its own: switching folders switches it
  if (custom !== customKey) {
    customKey = custom
    if (S.customTheme) setCustomTheme(S.customTheme)
    else {
      DAISY.custom = null
      const at = THEME_NAMES.indexOf('custom')
      if (at >= 0) THEME_NAMES.splice(at, 1)
    }
  }
  loadKept()
  if (S.cTheme && THEME_SENTENCES.includes(S.cTheme) && !DAISY[S.cTheme])
    void G.themeEnsure(S.cTheme).then((r) => r.ok && applyLook())
  let mode = S.theme === 'auto' ? autoTheme() : S.theme,
    pal = null,
    key = ''
  // only a color theme the person (or Zod) chose changes the palette: the wallpaper never tints the sidebar or panels
  // (a routine that is on may pick one of them while it is on: never saved, gone when the routine is off)
  const mm = G.CX?.folders
  const modeTheme = mm && !mm.safe && (mm.routines || []).some((k) => k.on && k.name === mm.ui?.from) ? mm.ui.theme : ''
  const ct = modeTheme && DAISY[modeTheme] ? modeTheme : S.cTheme
  if (ct && ct !== 'zod' && DAISY[ct]) {
    pal = DAISY[ct]
    mode = pal.mode
    key = ct
  }
  V.PAL = pal
  // the key names the palette by what is in it: custom themes all share one name, and a texture drawn in the old colours must not be reused
  V.PALKEY = pal ? `${key}:${fingerprint(pal)}` : key
  setTheme(mode)
  keepSplash(S)
  dirty()
}

/* ---------- background pattern + wallpaper drawing (blur, parallax, crossfade) ---------- */
const patTexCache = {}

function patTex(kind) {
  if (patTexCache[kind]) return patTexCache[kind]
  const c = document.createElement('canvas')
  c.width = c.height = 48
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  if (kind === 'dots') {
    g.beginPath()
    g.arc(24, 24, 2.2, 0, 7)
    g.fill()
  } else if (kind === 'grid') {
    g.fillRect(0, 0, 48, 1.5)
    g.fillRect(0, 0, 1.5, 48)
  } else g.fillRect(0, 23, 48, 1.5)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.generateMipmaps = false
  t.minFilter = t.magFilter = THREE.LinearFilter
  patTexCache[kind] = t
  return t
}

const patMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, opacity: 0.1 }),
)

patMesh.renderOrder = -5

patMesh.frustumCulled = false

patMesh.visible = false

scene.add(patMesh)

const RULER_FS = `varying vec2 vUv;
uniform vec2 uRes; uniform vec4 uBox; uniform vec4 uIns; uniform float uHov; uniform float uTime; uniform float uSeed; uniform sampler2D uB; uniform vec2 uS; uniform float uHas;
uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform vec3 uBase; uniform vec2 uPar;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec2 p = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  vec2 c = uBox.xy + uBox.zw * 0.5, hs = uBox.zw * 0.5; float r = min(hs.x, 60.0);
  vec2 q = abs(p - c) - hs + r + 30.0; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  float mask = 1.0 - smoothstep(-26.0, 40.0, d); if (mask < 0.004) discard;
  vec3 col = uBase;
  if (uHas > 0.5) { vec2 ic = uIns.xy + uIns.zw * 0.5; float sc = max(uIns.z / uS.x, uIns.w / uS.y) * 1.06; vec2 uv = (p - ic) / (sc * uS) + 0.5 + uPar; col = texture2D(uB, clamp(uv, 0.001, 0.999)).rgb * 0.42; }
  col = mix(col, uBase * 0.6, 0.55);
  float a = mask * mask * (0.14 + 0.78 * uHov);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`

const rulerMat = new THREE.ShaderMaterial({
  transparent: true,
  depthTest: false,
  vertexShader: WALL_VS,
  fragmentShader: RULER_FS,
  uniforms: {
    uRes: { value: new THREE.Vector2(1, 1) },
    uBox: { value: new THREE.Vector4() },
    uIns: { value: new THREE.Vector4() },
    uHov: { value: 0 },
    uTime: { value: 0 },
    uSeed: { value: 0.3 },
    uB: { value: null },
    uS: { value: new THREE.Vector2(1, 1) },
    uHas: { value: 0 },
    uC1: { value: new THREE.Color() },
    uC2: { value: new THREE.Color() },
    uC3: { value: new THREE.Color() },
    uBase: { value: new THREE.Color() },
    uPar: { value: new THREE.Vector2() },
  },
})

const rulerMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), rulerMat)

rulerMesh.renderOrder = -8

rulerMesh.frustumCulled = false

rulerMesh.visible = false

scene.add(rulerMesh)

export function updateRulerFx() {
  const r = st.rlRect,
    h = st.rlHov || 0,
    on = !!r && (st.view === 'chat' || V.SPLIT) && h > 0.01 && !G.FULLONLY()
  rulerMesh.visible = false
  if (!on) return
  const u = rulerMat.uniforms
  u.uRes.value.set(V.W, V.H)
  u.uBox.value.set(r[0], r[1], r[2], r[3])
  u.uHov.value = h
  u.uTime.value = performance.now() / 1000
  u.uSeed.value = st.rlSeed == null ? 0.3 : st.rlSeed
  u.uC1.value.set(T('#e8b84a'))
  u.uC2.value.set(T('#4f86e8'))
  u.uC3.value.set(T('#f472b6'))
  u.uBase.value.set(T('#1b1b1a')).multiplyScalar(0.7)
  const has = wallOn() && wall.blur[1]
  u.uHas.value = has ? 1 : 0
  if (has) {
    u.uB.value = wall.blur[1]
    u.uS.value.set(...wall.s[1])
    u.uIns.value.set(mirX(V.INS.x, V.INS.w), V.INS.y, V.INS.w, V.INS.h)
    u.uPar.value.set(wall.par[0] * -0.025, wall.par[1] * -0.025)
  }
  rulerMesh.scale.set(V.W, V.H, 1)
  rulerMesh.position.set(V.W / 2, -V.H / 2, 0)
}

let patKind = ''

export function updatePattern() {
  const k = st.settings.pattern
  patMesh.visible = k !== 'none' && !G.FULLONLY()
  if (!patMesh.visible) return
  const m = patMesh.material
  if (patKind !== k) {
    patKind = k
    m.map = patTex(k)
    m.needsUpdate = true
  }
  m.color.set(V.THEME === 'dark' ? '#ffffff' : '#000000')
  const w = V.INS.w - 12,
    h = V.INS.h - 12
  patMesh.scale.set(w, h, 1)
  patMesh.position.set(mirX(V.INS.x, V.INS.w) + V.INS.w / 2, -(V.INS.y + V.INS.h / 2), 0)
  m.map.repeat.set(w / 48, h / 48)
}

export const WM = [0, 0],
  ATS = {},
  LCUR = Array.from({ length: 6 }, () => ({ cx: 0, cy: 0, rx: 0, ry: 0 }))

Object.assign(G, { applyLook, paletteFrom, wallMat })
