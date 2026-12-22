// ── Morph: Zod's own shape-shifting pet, in three dimensions ──────────────────────────────────────────────────────────────────────────────
// A small translucent raspberry jelly, in the spirit of Morph from Treasure Planet. He keeps the pointer company (the real pointer stays: he trails a
// little behind it, lower right) and does what Morph does:
//   * he is liquid: a main lump, a bunch of berry-like bulbs, and drops that break off him when the pointer is whisked about, all melted together
//     (ray marched on a small quad, with real lighting, see-through in the middle and solid at the rim, with dark mottled patches inside);
//   * he sees: his big cream eyes (iris ring, black pupil, glint) rise on stalks of jelly and lean toward the pointer, and his head turns after it;
//   * he has hands: two arms of jelly that reach for what he is looking at, and wave when he is happy;
//   * he fits into things: when the pointer rests on a button or a field he slides in and takes its shape, a rounded box lying flat in it,
//     and flows back out when the pointer moves on;
//   * he has moods: a mouth that opens (wide when you press, a little while the agent works), blinks, a dizzy look while the agent is busy.
// All of it is in screen pixels (y down, like the page) and drawn after everything else, on top (renderMorph, called from frameLoop.js). He is never in the way:
// he has no hit region, so every click goes through him.
import * as THREE from 'three'
import { st } from './appState.js'
import { cat, catStep, catThink } from './morphCat.js'
import { applyChar, clearChar, makeFace } from './morphFace.js'
import { formTextures } from './morphForms.js'
import { playTick } from './morphPlay.js'
import { CAM_D, DS, mixHex, T } from './renderCore.js'
import { V } from './shared.js'

const MAXP = 64,
  SMALL = 0.5, // he is a small thing: this much of his natural size
  BODY = '#c8485b', // raspberry
  EDGE = '#7c2236',
  EYE = '#fff1e6',
  IRIS = '#a8705a',
  TONGUE = '#f2708f',
  fine = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches,
  clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  sm = (v, to, dt, k = 10) => v + (to - v) * (1 - Math.exp(-k * dt))

// the bulbs on him at rest: [x, y, width, height] from his middle (like a bunch of berries)
const BULBS = [
  [-5.5, -10, 11, 9],
  [5, -11, 12, 10],
  [13, -3, 8, 8],
  [-14, -4, 9, 9],
  [-15, 6, 7, 7],
  [-6, 11, 11, 8],
  [8, 11, 10, 8],
  [15, 7, 6, 6],
  [-1, -14, 7, 6],
]

const M = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  t: 0,
  seen: 0,
  w: 13,
  h: 11,
  jx: 0,
  jy: 0,
  jvx: 0,
  jvy: 0,
  look: [0, 0],
  blinkAt: 0,
  blink: 0,
  open: 0.25,
  fit: 0,
  mo: 0, // how far he has turned into a form (0 = himself, 1 = the form)
  form: null,
  show: null, // the form on show (it lags behind the wanted one, see updateMorph)
  lidS: 0, // how far his lids are shut (eased)
  box: null, // what he is fitting into: { x, y, w, h }
  still: 0, // since when the pointer has rested on one thing
  on: false,
  moving: false,
  lastMove: 0,
  drops: [],
  spawn: 0,
  hand: [0, 1].map(() => ({ x: 0, y: 0, vx: 0, vy: 0 })), // his hands, each on a loose spring
  lumps: BULBS.map(() => ({ x: 0, y: 0, w: 8, h: 8, vx: 0, vy: 0, vw: 0, vh: 0 })),
}

/* ---------- the camera: the plane z = 0 is the screen's pixels, as on the page ---------- */
const zc = new THREE.PerspectiveCamera(30, 1, 100, 3000)
zc.matrixAutoUpdate = false
let camKey = ''
function aim() {
  const key = `${V.W}x${V.H}`
  if (key === camKey) return
  camKey = key
  const k = zc.near / CAM_D
  zc.position.set(V.W / 2, -V.H / 2, CAM_D)
  zc.updateMatrix()
  zc.updateMatrixWorld(true)
  zc.projectionMatrix.makePerspective((-V.W / 2) * k, (V.W / 2) * k, (V.H / 2) * k, (-V.H / 2) * k, zc.near, zc.far)
  zc.projectionMatrixInverse.copy(zc.projectionMatrix).invert()
}

const zs = new THREE.Scene(),
  head = new THREE.Group() // what turns with his head: the eyes and the mouth
zs.add(new THREE.AmbientLight(0xffffff, 1.15))
const sun = new THREE.DirectionalLight(0xfff3e0, 2.6)
sun.position.set(-0.5, 0.7, 0.65)
zs.add(sun, head)

const col = (hex) => new THREE.Color(hex),
  lit = (hex, o = {}) =>
    new THREE.MeshStandardMaterial({
      color: col(hex),
      roughness: 0.42,
      metalness: 0.05,
      transparent: true,
      depthTest: false,
      ...o,
    }),
  ball = new THREE.SphereGeometry(1, 20, 14),
  put = (mesh, order) => {
    mesh.renderOrder = order
    return mesh
  }

/* ---------- the liquid body (ray marched) ---------- */
const uP = Array.from({ length: MAXP }, () => new THREE.Vector4()),
  uR = Array.from({ length: MAXP }, () => new THREE.Vector4()),
  U = {
    uCam: { value: new THREE.Vector3() },
    uC: { value: new THREE.Vector3() },
    uN: { value: 0 },
    uP: { value: uP },
    uR: { value: uR },
    uK: { value: 5 },
    uZ: { value: 20 },
    uRI: { value: new THREE.Matrix3() },
    uRF: { value: new THREE.Matrix3() },
    uBody: { value: col(BODY).convertLinearToSRGB() },
    uOut: { value: col(EDGE).lerp(col(BODY), 0.35).convertLinearToSRGB() },
    uBlot: { value: col('#4a1020').convertLinearToSRGB() },
    uBB: { value: new THREE.Vector2(13, 11) },
    uSdf: { value: null },
    uCol: { value: null },
    uIc: { value: new THREE.Vector4(44, 0, 0, 4.5) }, // the form: size, how far he has turned into it, has colours, thickness
    uAn: { value: new THREE.Vector3(0, 1, 0) }, // its movement: turn, scale
    uOff: { value: new THREE.Vector2() },
    uSq: { value: new THREE.Vector2(1, 1) }, // squash and stretch of the form
    uBx: { value: new THREE.Vector4(10, 8, 5, 6) }, // the element he has become: half width, half height, depth, corner radius
    uFlat: { value: new THREE.Vector4(1, 1, 1, 0) }, // a character's flat colour, and how far he has become it
    uFt: { value: 0 }, // how far he has become it
  },
  bodyMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: U,
    vertexShader:
      'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `precision highp float;
      #define MAXP ${MAXP}
      uniform vec3 uCam, uC, uBody, uOut, uBlot; uniform int uN; uniform vec4 uP[MAXP]; uniform vec4 uR[MAXP];
      uniform float uK, uZ; uniform mat3 uRI, uRF; uniform vec2 uBB; varying vec3 vW;
      uniform sampler2D uSdf, uCol; uniform vec4 uIc; uniform vec3 uAn; uniform vec2 uOff; uniform vec2 uSq; uniform vec4 uBx; uniform float uFt; uniform vec4 uFlat;
      vec2 iuv(vec3 p){ vec2 q = p.xy - uOff; float cs = cos(uAn.x), sn = sin(uAn.x); q = mat2(cs, sn, -sn, cs) * q / uAn.y / uSq; return q / uIc.x + 0.5; }
      float dIcon(vec3 p){ vec2 uv = iuv(p); vec2 ex = max(abs(uv - 0.5) - 0.5, 0.0); float d2 = ((texture2D(uSdf, uv).r - 0.5) * 2.0 * 12.0 / 96.0 + length(ex)) * uIc.x * uAn.y * min(uSq.x, uSq.y) - uAn.z; float dz = abs(p.z) - uIc.w; return length(vec2(max(d2, 0.0), max(dz, 0.0))) + min(max(d2, dz), 0.0); }
      float ell(vec3 p, vec3 c, vec3 r){ vec3 q = p - c; float k0 = length(q / r), k1 = length(q / (r * r)); return k1 < 1e-5 ? (k0 - 1.0) * min(r.x, min(r.y, r.z)) : k0 * (k0 - 1.0) / k1; }
      float box(vec3 p, vec3 c, vec3 r, float w){ vec3 q = abs(p - c) - (r - vec3(w)); return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - w; }
      float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
      float map(vec3 p){ float d = 1e5; for(int i = 0; i < MAXP; i++){ if(i >= uN) break; d = smin(d, uR[i].w > 0.0 ? box(p, uP[i].xyz, uR[i].xyz, uR[i].w) : ell(p, uP[i].xyz, uR[i].xyz), uK); } if (uIc.y > 0.001) d = mix(d, dIcon(p), uIc.y); if (uFt > 0.001) d = mix(d, box(p, vec3(0.0), uBx.xyz, uBx.w), uFt); return d; }
      void main(){
        vec3 ro = uCam - uC, rd = normalize(vW - uCam);
        float t = (uZ - ro.z) / rd.z, t1 = (-uZ - ro.z) / rd.z, minD = 1e3; bool hit = false;
        for(int i = 0; i < 56; i++){ float d = map(uRI * (ro + rd * t)); minD = min(minD, d); if(d < 0.12){ hit = true; break; } t += max(d * 0.85, 0.05); if(t > t1) break; }
        float cover = hit ? 1.0 : clamp(1.0 - minD / 0.9, 0.0, 1.0) * 0.9;
        if(cover < 0.01) discard;
        vec3 p = uRI * (ro + rd * t); vec2 e = vec2(0.4, -0.4);
        vec3 n = normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
        vec3 nw = normalize(uRF * n), L = normalize(vec3(-0.5, 0.7, 0.65));
        float dif = clamp(dot(nw, L), 0.0, 1.0), amb = 0.5 + 0.5 * nw.y, fre = pow(1.0 - clamp(nw.z, 0.0, 1.0), 2.2);
        vec3 c = uBody * (0.42 + 0.3 * amb + 0.55 * dif);
        c += vec3(1.0) * pow(clamp(dot(nw, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 48.0) * 0.55;
        // dark mottled patches inside, like the stains in Morph's jelly
        float mot = sin(p.x * 0.23 + 1.3 + sin(p.y * 0.31) * 1.7) * sin(p.y * 0.27 - 0.4 + sin(p.x * 0.19) * 1.4) + 0.5 * sin(p.x * 0.11 + p.y * 0.17 + p.z * 0.3);
        float bl = max(smoothstep(1.0, 0.3, length((p.xy - vec2(-0.22 * uBB.x, -0.12 * uBB.y)) / vec2(4.6, 3.4))) * step(0.35, nw.z) * 0.55, smoothstep(0.25, 0.95, mot) * 0.9);
        c = mix(c, uBlot, bl);
        c = mix(c, uOut, clamp(fre * 1.15, 0.0, 0.9));
        // a jelly: see-through in the middle, more solid toward the edges, with a soft glow from inside
        c = mix(c, uBody * 1.3 + 0.08, 0.3 * (1.0 - fre));
        // an emoji form takes only the emoji's shape: his colour and see-through look stay exactly his own
        // a character of the sheet is solid and flat-coloured (with just enough light on it to stay round)
        vec3 fc = uFlat.rgb * (0.82 + 0.28 * dif + 0.1 * amb) + vec3(1.0) * pow(clamp(dot(nw, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 60.0) * 0.12;
        c = mix(c, fc, uFlat.w);
        gl_FragColor = vec4(c, cover * mix(mix(0.8, 0.98, clamp(fre * 1.7 + bl * 0.5, 0.0, 1.0)), 1.0, uFlat.w));
      }`,
  }),
  bodyQuad = put(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bodyMat), 1)
bodyQuad.frustumCulled = false
zs.add(bodyQuad)

const shadow = put(
  new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { uA: { value: 0.28 } },
      vertexShader:
        'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform float uA; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.0, 0.0, 0.0, uA * smoothstep(1.0, 0.1, d)); }',
    }),
  ),
  0,
)
shadow.frustumCulled = false
zs.add(shadow)

/* ---------- eyes and mouth ---------- */
// the toys he plays with: a ball (the theme's colour), yarn, a cube, a toy mouse, a laser dot; each is built at unit size and scaled to its radius
const toyMat = (hex, o = {}) => lit(hex, { roughness: 0.35, opacity: 1, ...o }),
  ballToy = put(new THREE.Mesh(ball, toyMat('#ffffff')), 2),
  TOYMESH = {
    ball: ballToy,
    yarn: (() => {
      const g = new THREE.Group()
      g.add(put(new THREE.Mesh(ball, toyMat('#e8709c')), 2))
      for (const r of [0.2, 0.9, 1.6]) {
        const t = put(new THREE.Mesh(new THREE.TorusGeometry(1.01, 0.07, 6, 24), toyMat('#b84a73')), 3)
        t.rotation.set(r, r * 2, 0)
        g.add(t)
      }
      return g
    })(),
    cube: put(new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.7, 1.7), toyMat('#4f86e8')), 2),
    mouse: (() => {
      const g = new THREE.Group(),
        body = put(new THREE.Mesh(ball, toyMat('#c9c9d2')), 2)
      body.scale.set(1.5, 0.95, 0.95)
      g.add(body)
      for (const sx of [0.55, 0.95]) {
        const ear = put(new THREE.Mesh(ball, toyMat('#f0a6b8')), 3)
        ear.scale.setScalar(0.38)
        ear.position.set(sx, 0.8, 0.2)
        g.add(ear)
      }
      const tail = put(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.3, 6), toyMat('#f0a6b8')), 2)
      tail.rotation.z = Math.PI / 2
      tail.position.x = -1.9
      g.add(tail)
      return g
    })(),
    dot: (() => {
      const g = new THREE.Group()
      g.add(
        put(
          new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, depthTest: false })),
          4,
        ),
      )
      const glow = put(
        new THREE.Mesh(
          ball,
          new THREE.MeshBasicMaterial({ color: 0xff5555, transparent: true, opacity: 0.28, depthTest: false }),
        ),
        3,
      )
      glow.scale.setScalar(2.4)
      g.add(glow)
      return g
    })(),
  }
for (const k in TOYMESH) {
  TOYMESH[k].visible = false
  zs.add(TOYMESH[k])
}

// the Z's that float up from him while he sleeps: three of them, each starting a third of a cycle after the last
const zCanvas = document.createElement('canvas')
zCanvas.width = zCanvas.height = 64
{
  const g = zCanvas.getContext('2d')
  g.font = '700 54px "Inter","Segoe UI",Arial,sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#fff'
  g.fillText('Z', 32, 36)
}
const zTex = new THREE.CanvasTexture(zCanvas),
  zzz = [0, 1, 2].map(() => {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: zTex, transparent: true, depthTest: false, opacity: 0 }),
    )
    sp.renderOrder = 9
    sp.visible = false
    zs.add(sp)
    return sp
  })

const eyes = [0, 1].map(() => {
    const grp = new THREE.Group(),
      white = put(new THREE.Mesh(ball, lit(EYE, { roughness: 0.25, opacity: 0.93 })), 3),
      iris = put(new THREE.Mesh(ball, lit(IRIS, { roughness: 0.3, opacity: 0.95 })), 3.5),
      pupil = put(new THREE.Mesh(ball, lit('#000000', { roughness: 0.15 })), 4),
      glint = put(
        new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false })),
        5,
      )
    grp.add(white, iris, pupil, glint)
    head.add(grp)
    return { white, iris, pupil, glint, grp }
  }),
  mouth = put(new THREE.Mesh(ball, lit('#2a0610', { roughness: 0.6, opacity: 0.7 })), 3),
  tongue = put(new THREE.Mesh(ball, lit(TONGUE, { roughness: 0.35, opacity: 0.85 })), 4)
// a smile (or frown) as a curve, and a pair of sunglasses: the faces the geometric characters pull
const smileM = put(
    new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 8, 24, Math.PI), lit('#2a0610', { roughness: 0.6, opacity: 0.75 })),
    3,
  ),
  glasses = new THREE.Group()
for (const sx of [-1, 1]) {
  const lens = put(new THREE.Mesh(ball, lit('#101010', { roughness: 0.18, metalness: 0.4, opacity: 0.95 })), 8)
  lens.position.x = sx * 6.5
  lens.scale.set(1.4, 0.95, 0.5)
  glasses.add(lens)
}
const bridge = put(new THREE.Mesh(new THREE.BoxGeometry(5, 0.9, 0.9), lit('#101010', { opacity: 0.95 })), 8)
bridge.position.set(0, 0.4, 0)
glasses.add(bridge)
glasses.visible = false
smileM.visible = false
head.add(mouth, tongue, smileM, glasses)
const FACE = makeFace(head) // the characters' faces (morphFace.js)

/* ---------- his colours come from the theme: its accent for the jelly, deepened with its ink for the rim and the stains ---------- */
let paintKey = ''
const bodyFlat = new THREE.Color() // his flat colour (the theme's primary), as the screen knows it
const themed = (hex) => new THREE.Color(T(hex))
function paint() {
  const key = `${V.THEME}|${V.PALKEY}|${DS.accent}|${DS.ink}` // (the palette key changes whenever the theme colour does)
  if (key === paintKey) return
  paintKey = key
  const body = DS.accent,
    edge = mixHex(DS.accent, DS.ink, 0.62)
  U.uBody.value.copy(themed(body)).convertLinearToSRGB()
  bodyFlat.copy(U.uBody.value)
  U.uOut.value.copy(themed(edge)).lerp(themed(body), 0.35).convertLinearToSRGB()
  U.uBlot.value.copy(themed(mixHex(DS.accent, DS.ink, 0.68))).convertLinearToSRGB()
  for (const E of eyes) {
    E.white.material.color.set('#ffffff') // (white eyes with black pupils, like the sheet)
    E.pupil.material.color.set('#121212')
  }
  mouth.material.color.set('#ee3b45')
  tongue.material.color.set('#ff7d8d')
  smileM.material.color.set('#121212')
  ballToy.material.color.copy(themed(mixHex(DS.accent, '#ffffff', 0.35)))
  for (const z of zzz) z.material.color.copy(themed(mixHex(DS.accent, '#ffffff', 0.55)))
}

/* ---------- what he does, each frame (called from frameLoop.js) ---------- */
const q = new THREE.Quaternion(),
  eu = new THREE.Euler(),
  m4 = new THREE.Matrix4()

/** The button, field or card the pointer is resting on, if it is a size he can fit into. */
function thingUnder(mx, my) {
  for (let i = V.regions.length - 1; i >= 0; i--) {
    const r = V.regions[i]
    if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h)
      return r.w >= 16 && r.w <= 260 && r.h >= 14 && r.h <= 80 && r.cur !== 'default' ? r : null
  }
  return null
}

/** Is he moving (so the page must be drawn again this frame)? */
export const morphBusy = () => M.on && (M.moving || performance.now() - M.lastMove < 3500)

export function updateMorph(dt, now) {
  M.dt = dt
  M.on = false && fine && !st.play && !!st.settings.morph // Zorphy, the pet, is off for now: no setting turns him on (Settings has none), and an old morph: true in a file does not
  if (!M.on) return
  // with the pointer over the page he keeps it company; without it (or when it has been still a long while) he lives his own life (morphPlay.js)
  const inWin = !!st.mouseIn && !!st.mouse,
    [mx, my] = inWin ? st.mouse : [M.x || V.W * 0.6, M.y || V.H * 0.6]
  if (inWin && Math.hypot(mx - (M.pmx ?? mx), my - (M.pmy ?? my)) > 1.5) {
    M.lastMove = now
    M.pmx = mx
    M.pmy = my
  }
  const still = inWin ? now - M.lastMove : 1e9
  if (now - M.seen > 800) {
    // he has just arrived: he appears beside the pointer
    M.x = mx + 30
    M.y = my + 26
    M.vx = M.vy = 0
    for (const l of M.lumps) Object.assign(l, { x: 0, y: 0, vx: 0, vy: 0 })
  }
  M.seen = now
  const P = playTick(now, { inWin, still, mx, my })
  // the form he shows changes only while he is (nearly) himself: one form shrinks away before the next one grows, so nothing pops
  if (!M.show) M.show = P.form
  else if (P.form && P.form.key !== M.show.key && M.mo < 0.08) M.show = P.form
  else if (!P.form && M.mo < 0.01) M.show = null
  M.form = M.show
  M.mo = sm(M.mo, M.show && P.form && P.form.key === M.show.key ? 1 : 0, dt, P.form ? 6 : 8)
  // on his own (the pointer still or away) he lives like a cat, with real physics (morphCat.js)
  cat.formR = M.show ? M.h * 0.66 * (1 - M.mo) + (M.show.char ? 31 : 27) * SMALL * M.mo : null
  catThink(M, { inWin, still, mx, my, form: P.form }, dt, now)
  const hs = dt / Math.max(1, Math.ceil(dt * 120)), // springs are stepped in slices of at most 1/120 s, so they feel the same at any frame rate
    steps = Math.max(1, Math.ceil(dt * 120))
  // fitting in: when the pointer has rested on a small thing (a button) he settles on it at his own size; when it moves on he flows back out
  // becoming an element: when the pointer has rested on a button, pill or field (or he has wandered onto one) he turns into exactly that element, its size and its
  // rounded shape, lying flat on it with his eyes on it; when the pointer moves on he flows back out
  const away0 = !cat.on && P.target && (!inWin || still > 9000),
    under =
      !P.form &&
      !cat.on &&
      ((inWin && still > 450 && thingUnder(mx, my)) ||
        (away0 && Math.hypot(M.x - P.target[0], M.y - P.target[1]) < 10 && thingUnder(P.target[0], P.target[1])))
  M.box = under ? { x: under.x + under.w / 2, y: under.y + under.h / 2, w: under.w, h: under.h } : null
  M.fit = sm(M.fit, M.box ? 1 : 0, dt, M.box ? 7 : 11)
  const fit = M.fit,
    away = !cat.on && P.target && (!inWin || still > 9000),
    tx = M.box ? M.box.x : away ? P.target[0] : mx + 30,
    ty = M.box ? M.box.y : away ? P.target[1] : my + 26
  // he follows on a springy spring: it glides, a little behind the pointer, and overshoots a little, like a jelly
  for (let k = 0; k < steps; k++)
    if (cat.on) catStep(M, hs, now)
    else {
      M.vx += ((tx - M.x) * 95 - M.vx * 9.5) * hs
      M.vy += ((ty - M.y) * 95 - M.vy * 9.5) * hs
      M.x += M.vx * hs
      M.y += M.vy * hs
    }
  const speed = Math.hypot(M.vx, M.vy),
    s = Math.min(1, speed / 900),
    dx = speed > 30 ? M.vx / speed : 0,
    dy = speed > 30 ? M.vy / speed : 0
  M.moving =
    speed > 6 ||
    cat.on ||
    M.zz > 0.02 ||
    !!M.form ||
    M.mo > 0.01 ||
    !!P.target ||
    M.fit > 0.01 ||
    M.blinkLeft > 0 ||
    M.lidS > 0.02 ||
    M.drops.length > 0
  // the whole body is a jelly on springs: every push sets it wobbling
  for (let k = 0; k < steps; k++) {
    M.jvx += (-M.jx * 130 - M.jvx * 3.6 - clamp(M.vx, -900, 900) * 0.0016 + Math.sin(now / 97) * 0.12) * hs
    M.jvy += (-M.jy * 130 - M.jvy * 3.6 - clamp(M.vy, -900, 900) * 0.0016 + Math.cos(now / 83) * 0.12) * hs
    M.jx = clamp(M.jx + M.jvx * hs, -0.5, 0.5)
    M.jy = clamp(M.jy + M.jvy * hs, -0.5, 0.5)
  }
  const wob = (1 + 0.03 * Math.sin(now / 260)) * (1 + M.jx - M.jy * 0.4),
    bw0 = 13 * (1 + 0.28 * s * Math.abs(dx) - 0.12 * s * Math.abs(dy)),
    bh0 = 11 * (1 + 0.28 * s * Math.abs(dy) - 0.12 * s * Math.abs(dx))
  M.w = sm(M.w, (M.box ? M.box.w / 2 : bw0 * wob) * (1 + (cat.on ? cat.wide * 0.35 + cat.low * 0.22 : 0)), dt, 11)
  M.h = sm(
    M.h,
    (M.box ? M.box.h / 2 : bh0 * (2 - wob)) *
      (1 + M.jy * 0.3) *
      (cat.on ? 1 - cat.low * 0.34 + (cat.mode === 'sleep' ? Math.sin(now / 520) * 0.04 : 0) : 1),
    dt,
    11,
  )
  // his eyes lead: he looks at the pointer, and the agent working makes him dizzy
  const gaze = cat.on ? cat.lookAt || [M.x + (M.vx < 0 ? -90 : 90), M.y - 10] : away ? P.target : [mx, my],
    sx = gaze[0] - M.x,
    sy = gaze[1] - M.y,
    dist = Math.hypot(sx, sy) || 1,
    near = Math.min(1, dist / 70)
  let lx = (sx / dist) * near,
    ly = (sy / dist) * near
  if (st.busy) {
    lx = Math.cos(now / 340) * 0.7
    ly = Math.sin(now / 340) * 0.7
  }
  M.look[0] = sm(M.look[0], lx, dt, 8)
  M.look[1] = sm(M.look[1], ly, dt, 8)
  M.blinkLeft = Math.max(0, (M.blinkLeft || 0) - Math.max(dt, 0.07)) // (two frames at the very least, however slow the screen)
  if (now > M.blinkAt) {
    M.blinkLeft = 0.14 // (counted in frames' time, not the clock, so a slow screen still sees the eyes open again)
    M.blinkAt = now + 2200 + Math.random() * 3200
  }
  // the mouth: small and calm, wide when the pointer is pressed, a little open while the agent works, a content smile when fitted in
  const wantOpen = st.down ? 0.95 : st.busy ? 0.5 + 0.2 * Math.sin(now / 200) : 0.22 + 0.06 * Math.sin(now / 700)
  M.open = sm(M.open, M.box ? 0.1 : cat.on && cat.open !== null ? cat.open : wantOpen, dt, 12)
  // the bulbs: each rides a springy spring toward its place, drifts a little, drags behind the way he moves, and sinks into him when he is fitted in
  const sec = now / 1000
  for (let k = 0; k < steps; k++)
    M.lumps.forEach((l, i) => {
      const [ox, oy, w, h] = BULBS[i],
        low = 1 + clamp(oy / 10, -0.6, 1.4),
        keep = 1 - fit,
        gx =
          ox * keep +
          (Math.sin(sec * 1.4 + i * 1.9) * 1.1 + Math.sin(sec * 7.3 + i * 2.7) * 0.5) * keep +
          clamp(-M.vx * 0.034 * low, -14, 14) * keep,
        gy =
          oy * keep +
          (Math.cos(sec * 1.1 + i * 2.3) * 1.1 + Math.cos(sec * 6.1 + i * 1.3) * 0.5) * keep +
          clamp(-M.vy * 0.034 * low, -14, 14) * keep,
        want = { x: gx, y: gy, w: w * (0.4 + 0.6 * keep), h: h * (0.4 + 0.6 * keep) }
      for (const k of ['x', 'y', 'w', 'h']) {
        const v = `v${k}`
        l[v] += ((want[k] - l[k]) * 105 - l[v] * 7.5) * hs
        l[k] += l[v] * hs
      }
    })
  // his hands hang from his sides and swing after what he looks at, each on a loose spring so that they flop and trail like jelly
  const seeing = Math.min(1, Math.hypot(M.look[0], M.look[1]))
  for (let k = 0; k < steps; k++)
    M.hand.forEach((h, i) => {
      const sd = i ? 1 : -1,
        wave = Math.sin(sec * 2.4 + sd * 1.7) * 1.8 + (M.open > 0.7 ? Math.sin(sec * 9 + sd) * 2.6 : 0),
        gx = sd * (M.w * 0.75 + 4) + M.look[0] * 12 * seeing,
        gy = M.h * 0.55 + 5 + M.look[1] * 9 * seeing + wave
      h.vx += ((gx - h.x) * 70 - h.vx * 6.5 - M.vx * 0.5) * hs
      h.vy += ((gy - h.y) * 70 - h.vy * 6.5 - M.vy * 0.5) * hs
      h.x += h.vx * hs
      h.y += h.vy * hs
    })
  // the trail: while the pointer is whisked about, drops break off him; once it slows they are drawn back in
  if (speed > 520 && now - M.spawn > 45 && M.drops.length < 7) {
    M.spawn = now
    M.drops.push({
      x: M.x - dx * M.w * 0.4 + (Math.random() - 0.5) * M.w,
      y: M.y + M.h * 0.3,
      vx: M.vx * 0.4,
      vy: M.vy * 0.4 + 40,
      r: 1.6 + Math.random() * 2.4,
      life: 0.8 + Math.random() * 0.5,
    })
  }
  const slow = speed < 260
  M.drops = M.drops.filter((d) => {
    d.life -= dt * (slow ? 0.4 : 1)
    d.vx += ((M.x - d.x) * (slow ? 240 : 12) - d.vx * 7) * dt
    d.vy += ((M.y - d.y) * (slow ? 240 : 12) - d.vy * 7 + (slow ? 0 : 320)) * dt
    d.x += d.vx * dt
    d.y += d.vy * dt
    return d.life > 0 && !(slow && Math.hypot(d.x - M.x, d.y - M.y) < Math.max(M.w, M.h) * 0.35)
  })
  M.sec = sec
  layout(now)
}

const ease = (x) => x * x * (3 - 2 * x),
  fract = (x) => x - Math.floor(x)

/** How a character moves, by style (t: seconds since it appeared): turn, squash and stretch (sx, sy), slide (ox, oy up), all small and smooth. */
function motion(name, t) {
  const m = { rot: 0, sx: 1, sy: 1, ox: 0, oy: 0 },
    sin = Math.sin
  switch (name) {
    case 'squish': // two lobes squashing in turn
      m.sx = 1 + 0.13 * sin(t * 5)
      m.sy = 1 - 0.13 * sin(t * 5)
      break
    case 'thump': // sways, then thumps its chest
      m.ox = sin(t * 3) * 3
      m.rot = sin(t * 3) * 0.08
      m.sy = 1 + 0.07 * Math.max(0, sin(t * 6))
      break
    case 'roll':
      m.rot = sin(t * 1.3) * 0.3
      break
    case 'hop':
      m.oy = Math.abs(sin(t * 2.4)) * 5
      m.sy = 1 + 0.07 * Math.cos(t * 4.8)
      m.sx = 1 - 0.05 * Math.cos(t * 4.8)
      break
    case 'swing':
      m.rot = sin(t * 3.2) * 0.45
      break
    case 'float':
      m.oy = sin(t * 1.7) * 4
      m.sx = m.sy = 1 + 0.04 * sin(t * 3.4)
      break
    case 'wobble':
      m.rot = sin(t * 9) * 0.2
      break
    case 'stretch':
      m.sy = 1 + 0.2 * sin(t * 3)
      m.sx = 1 - 0.12 * sin(t * 3)
      break
    case 'wiggle':
      m.ox = sin(t * 8) * 2.6
      m.rot = sin(t * 8) * 0.1
      break
    case 'spin':
      m.rot = t * 2.5
      break
    case 'pulse': // a heartbeat
      m.sx = m.sy = 1 + 0.13 * Math.max(0, sin(t * 6)) ** 2
      break
    case 'shiver':
      m.ox = sin(t * 41) * 0.9
      m.oy = sin(t * 37) * 0.9
      break
    case 'march':
      m.ox = sin(t * 2.5) * 6
      m.oy = Math.abs(sin(t * 5)) * 2
      break
    case 'wave': // a ripple along it
      m.rot = sin(t * 4) * 0.12
      m.sx = 1 + 0.1 * sin(t * 8)
      break
    case 'burst': // turns a quarter, pauses, turns again
      m.rot = (Math.floor(t * 0.7) + ease(Math.min(1, fract(t * 0.7) * 3))) * 1.5708
      break
    case 'sway': // like a flower in wind
      m.rot = sin(t * 2) * 0.22
      m.ox = sin(t * 2) * 2
      break
    case 'bounce':
      m.oy = Math.abs(sin(t * 3)) * 6
      m.sy = 1 - 0.09 * Math.max(0, Math.cos(t * 6))
      m.sx = 1 + 0.06 * Math.max(0, Math.cos(t * 6))
      break
    case 'flip': // turns right over now and then
      m.rot = (Math.floor(t / 2.5) + ease(Math.min(1, fract(t / 2.5) * 4))) * Math.PI
      break
    case 'turn': // as if turning on a vertical axis
      m.sx = Math.max(0.25, Math.abs(Math.cos(t * 2)))
      break
    case 'steps': // jumps a sixth of a turn at a time
      m.rot = (Math.floor(t * 1.2) + ease(Math.min(1, fract(t * 1.2) * 3))) * (Math.PI / 3)
      break
    default:
  }
  return m
}

/** How his face behaves in each form (what it means): where he looks, how wide his eyes are, how far they are shut, how big his pupils, how open his mouth. */
const EXPR_MOOD = {
  smile: { open: 0.1, smile: 1 },
  cool: { open: 0.05, smile: 0.8, glasses: true },
  sleepy: { lid: 1, open: 0, smile: 0.5 },
  wink: { wink: 1, open: 0.1, smile: 1 },
  tongue: { open: 0.75, lid: 0.25, smile: 1, tongue: true },
  dizzy: { open: 0.3, pupil: 0.8, spin: true },
  shock: { big: 1.3, pupil: 0.55, open: 0.9 },
  grumpy: { lid: 0.45, open: 0, smile: -1 },
  smug: { lid: 0.5, open: 0, smile: 0.9, look: [0.8, 0] },
  laugh: { lid: 0.75, open: 0.95, smile: 1 },
}

function faceMood(says, t, expr) {
  const m = { look: [0, 0.1], big: 1, lid: 0, pupil: 1, open: 0.3, smile: 0, wink: 0, glasses: false, tongue: false }
  if (expr && EXPR_MOOD[expr]) {
    Object.assign(m, EXPR_MOOD[expr])
    if (m.spin)
      m.look = [Math.cos(t * 9) * 0.9, Math.sin(t * 9) * 0.9] // eyes that spiral
    else if (!m.look || m.look === EXPR_MOOD[expr].look) m.look = EXPR_MOOD[expr].look || [Math.sin(t * 1.3) * 0.4, 0.1]
    return m
  }
  if (says === 'working')
    Object.assign(m, { look: [Math.cos(t * 6) * 0.8, Math.sin(t * 6) * 0.8], open: 0.15 }) // dizzy, round and round
  else if (says === 'warning' || says === 'notification')
    Object.assign(m, { big: 1.3, pupil: 0.65, open: 0.8 }) // wide-eyed
  else if (says === 'thinking' || says === 'idea')
    Object.assign(m, { look: [0.7, -0.8], open: 0.1 }) // looking up and away
  else if (says === 'search' || says === 'bug')
    Object.assign(m, { look: [Math.sin(t * 3) * 0.9, 0.1], pupil: 1.2, open: 0.2 }) // looking about
  else if (says === 'sleep')
    Object.assign(m, { lid: 1, open: 0 }) // fast asleep
  else if (
    says === 'done' ||
    says === 'ok' ||
    says === 'love' ||
    says === 'happy' ||
    says === 'hello' ||
    says === 'music'
  )
    Object.assign(m, { lid: 0.45, open: 0.95, look: [0, -0.2] }) // a happy squint and a wide grin
  else if (says === 'lock' || says === 'pin') Object.assign(m, { big: 0.9, open: 0.05, look: [0, 0.3] })
  else m.look = [Math.sin(t * 1.3) * 0.5, Math.cos(t * 0.9) * 0.3] // idle: glancing about
  return m
}

/* ---------- lay out the 3D scene ---------- */
function layout(now) {
  paint()
  const cx = M.x,
    cy = M.y,
    bw = M.w * 2,
    bh = M.h * 2,
    fit = M.fit,
    sc = SMALL + (1 - SMALL) * fit, // how big he is: small, until he becomes an element (then exactly its size),
    depth = Math.max(5, Math.min(40, Math.min(bw, bh) * 0.52)) * (1 - 0.6 * fit),
    seeing = Math.min(1, Math.hypot(M.look[0], M.look[1]))
  // the head turns after what he looks at, and leans the way he moves
  q.setFromEuler(eu.set(M.look[1] * 0.22, M.look[0] * 0.3, -clamp(M.vx / 4000, -0.25, 0.25)))
  head.position.set(cx, -cy, 0)
  head.scale.setScalar(sc) // (his eyes, mouth and what is on them shrink with him)
  head.quaternion.copy(q)
  let n = 0,
    x0 = cx - bw / 2,
    x1 = cx + bw / 2,
    y0 = cy - bh / 2,
    y1 = cy + bh / 2
  const blob = (px, py, rx, ry, rz, round = 0) => {
    if (n >= MAXP) return
    uP[n].set((px - cx) * sc, -(py - cy) * sc, 0, 0)
    uR[n].set(Math.max(0.8, rx * sc), Math.max(0.8, ry * sc), Math.max(0.8, rz * sc), round * sc)
    n++
    x0 = Math.min(x0, cx + (px - cx - rx) * sc)
    x1 = Math.max(x1, cx + (px - cx + rx) * sc)
    y0 = Math.min(y0, cy + (py - cy - ry) * sc)
    y1 = Math.max(y1, cy + (py - cy + ry) * sc)
  }
  // asleep: Z, z, z float up and away from his head, growing and fading
  M.zz = sm(M.zz || 0, cat.on && cat.mode === 'sleep' ? 1 : 0, M.dt || 0.016, 4)
  zzz.forEach((z, i) => {
    const ph = (now / 2600 + i / 3) % 1
    z.visible = M.zz > 0.02
    z.material.opacity = M.zz * Math.min(1, ph * 4) * (1 - ph) * 0.95
    z.position.set(cx + (6 + ph * 22 + i * 2) * sc, -(cy - M.h * 0.75 * sc - 4 - ph * 30), 14)
    z.scale.setScalar((7 + ph * 8 + i * 1.5) * Math.max(sc, 0.8))
  })
  for (const k in TOYMESH) TOYMESH[k].visible = !!(cat.on && cat.toy && cat.toy.kind === k)
  if (cat.on && cat.toy) {
    const T = TOYMESH[cat.toy.kind]
    T.position.set(cat.toy.x, -cat.toy.y, 6)
    T.scale.setScalar(cat.toy.r)
    T.rotation.z = cat.toy.kind === 'dot' ? Math.sin(now / 500) * 0.15 : cat.toy.rot
    if (cat.toy.kind === 'mouse') T.scale.x = cat.toy.r * (cat.toy.vx < 0 ? 1 : -1) // it faces the way it runs
  }
  // his eyes lean toward what he looks at and rise on little stalks of jelly to see over things
  const eyeAt = [
    [-5.5, -6],
    [5, -7.5],
  ].map(([ex, ey]) => [ex + M.look[0] * 3.2 * seeing, ey + M.look[1] * 2.2 * seeing - 2.4 * seeing])
  // the body is two soft lobes (a heart or a bean) that swell and sag out of step, so it is never one rigid shape; fitted in, they spread along what he is in
  const sp = bw * 0.2
  blob(cx - sp, cy + Math.sin(M.sec * 1.7) * 0.9, bw * 0.34, bh / 2, depth)
  blob(cx + sp, cy + Math.cos(M.sec * 1.5) * 0.9, bw * 0.34, bh / 2, depth)
  blob(cx, cy + 1, bw / 2, bh / 2, depth)
  U.uFt.value = Math.min(1, fit * 1.15)
  U.uBx.value.set(bw / 2, bh / 2, 5, Math.min(bh / 2 - 0.5, Math.max(4, Math.min(bw, bh) * 0.28)))
  if (fit > 0.02) {
    x0 = Math.min(x0, cx - bw / 2 - 4)
    x1 = Math.max(x1, cx + bw / 2 + 4)
    y0 = Math.min(y0, cy - bh / 2 - 4)
    y1 = Math.max(y1, cy + bh / 2 + 4)
  }
  for (const l of M.lumps)
    if (Math.hypot(l.x, l.y) >= 2.5 || l.w >= 9)
      blob(cx + l.x, cy + l.y, l.w / 2, l.h / 2, (Math.min(l.w, l.h) / 2) * 0.95)
  for (let i = 0; i < 2; i++) {
    const [ex, ey] = eyeAt[i],
      bx = [-5.5, 5][i] * 0.6,
      by = [-6, -7.5][i] * 0.5 + 2
    for (const k of [0.4, 0.75]) blob(cx + bx + (ex - bx) * k, cy + by + (ey - by) * k, 2.9 - k, 2.9 - k, 2.9 - k)
  }
  // his hands: thin arms of jelly from his sides to a palm with little finger bulbs (the hands hang on springs, see updateMorph)
  if (fit < 0.5 && M.mo < 0.4)
    M.hand.forEach((h, i) => {
      const sd = i ? 1 : -1,
        ax = cx + sd * bw * 0.4,
        ay = cy + bh * 0.2,
        hx = cx + h.x,
        hy = cy + h.y
      for (const k of [0.3, 0.62]) blob(ax + (hx - ax) * k, ay + (hy - ay) * k, 2.3 - k, 2.3 - k, 2.3 - k)
      blob(hx, hy, 3.6, 3.3, 3.2)
      for (let j = -1; j <= 1; j++) blob(hx + sd * 2.6, hy + 2.6 + j * 2.6 + h.vy * 0.004, 1.9, 1.9, 1.8)
    })
  for (const d of M.drops) blob(d.x, d.y, d.r, d.r, d.r)
  U.uN.value = n
  U.uK.value = 7.5 * sc
  // a form he has turned into (an emoji); his face goes along with it
  let fox = 0,
    foy = 0,
    frot = 0
  if (M.form)
    M.lastF = {
      f: formTextures(M.form.key),
      anim: M.form.anim,
      t0: M.form.t0,
      says: M.form.says,
      expr: M.form.expr,
      char: M.form.char,
    }
  if (M.lastF && M.mo > 0.005) {
    const { f, char: ch } = M.lastF,
      pop = 1 - (1 - Math.min(1, M.mo)) ** 2,
      flat = ch
        ? bodyFlat.clone().lerp(new THREE.Color(ch.color).convertLinearToSRGB(), Math.min(1, M.mo * 1.4))
        : bodyFlat
    // (a form holds perfectly still: it only grows in and shrinks out, it never wiggles, bounces or flickers; a character is bigger, solid and flat-coloured)
    U.uSdf.value = f.sdf
    U.uCol.value = f.col || f.sdf
    U.uIc.value.set((ch ? 62 : 54) * sc, M.mo, 0, (ch ? 8 : 7) * sc)
    const mv = ch?.motion ? motion(ch.motion, (now - M.lastF.t0) / 1000) : { rot: 0, sx: 1, sy: 1, ox: 0, oy: 0 }
    U.uAn.value.set(mv.rot, 0.5 + 0.5 * pop, ch ? 0 : 2.6 * sc)
    U.uSq.value.set(mv.sx, mv.sy) // (an emoji is swelled a little, so it is as chunky and round as the characters)
    U.uOff.value.set(mv.ox * sc, mv.oy * sc)
    fox = mv.ox
    foy = mv.oy
    frot = -mv.rot
    head.scale.set(sc * (1 + (mv.sx - 1) * M.mo), sc * (1 + (mv.sy - 1) * M.mo), sc)
    U.uFlat.value.set(flat.r, flat.g, flat.b, 1)
    const ext = (ch ? 52 : 38) * sc
    x0 = Math.min(x0, cx - ext)
    x1 = Math.max(x1, cx + ext)
    y0 = Math.min(y0, cy - ext - 4 * sc)
    y1 = Math.max(y1, cy + ext)
  } else {
    U.uSq.value.set(1, 1)
    U.uIc.value.y = 0
    U.uFlat.value.set(bodyFlat.r, bodyFlat.g, bodyFlat.b, 1) // (he is solid and flat-coloured, like the characters of the sheet)
  }
  head.rotation.z += frot * M.mo
  const mood = faceMood(
      M.lastF && M.mo > 0.3 ? M.lastF.says : '',
      now / 1000,
      M.lastF && M.mo > 0.3 ? M.lastF.expr : '',
    ),
    mo = Math.min(1, M.mo)
  U.uZ.value = (Math.max(depth, 6) + 8) * sc
  U.uBB.value.set((bw / 2) * sc, (bh / 2) * sc)
  m4.makeRotationFromQuaternion(q.clone().invert())
  U.uRI.value.setFromMatrix4(m4)
  m4.makeRotationFromQuaternion(q)
  U.uRF.value.setFromMatrix4(m4)
  U.uC.value.set(cx, -cy, 0)
  U.uCam.value.copy(zc.position)
  const pad = 18
  bodyQuad.scale.set(x1 - x0 + pad * 2, y1 - y0 + pad * 2, 1)
  bodyQuad.position.set((x0 + x1) / 2, -(y0 + y1) / 2, 0)
  shadow.position.set(cx + 3 * sc, -(cy + (bh * 0.55 + 4) * sc), -5)
  shadow.scale.set((bw * 1.7 + 10) * sc, (bw * 0.6 + 6) * sc, 1)
  shadow.material.uniforms.uA.value = 0.28 * (1 - 0.7 * fit)
  // the eyes: cream balls that bulge out of the face, an iris ring, a black pupil that looks the way he looks, and a glint
  // as an element his eyes are as big as the element allows, wide apart on it
  const er =
      (7.6 * (1 - fit) + clamp(M.h * 0.4, 4, 7) * fit) *
      (1 + (mood.big - 1) * mo) *
      (1 - 0.1 * mo) *
      (cat.on ? cat.big : 1),
    face = Math.max(mo, fit),
    blinking = M.blinkLeft > 0,
    lidTo = blinking ? 1 : Math.max(mood.lid * mo, cat.on ? cat.lid : 0),
    ez = (ex, ey) =>
      Math.max(depth * 0.35, depth * Math.sqrt(Math.max(0, 1 - (ex / (bw / 2)) ** 2 - (ey / (bh / 2)) ** 2)))
  M.lidS = sm(M.lidS, lidTo, M.dt || 0.016, 30) // (the lids close and open smoothly)
  for (let i = 0; i < 2; i++) {
    // on a form his eyes sit on it (a little above its middle, wide apart) and ride along with it
    const ex0 = eyeAt[i][0] + ([-6.5, 6.5][i] - eyeAt[i][0]) * mo + fox * mo,
      ey0 = eyeAt[i][1] + (-3 - eyeAt[i][1]) * mo - foy * mo,
      ex = ex0 + ((i ? 1 : -1) * clamp(M.w * 0.45, 6.5, 18) - ex0) * fit,
      ey = ey0 + (-M.h * 0.06 - ey0) * fit,
      E = eyes[i],
      lid = Math.max(M.lidS, i === 1 ? mood.wink * mo : 0),
      open = Math.max(0.12, 1 - lid * 0.9),
      pr = Math.max(1.4, er * 0.44) * (1 + (mood.pupil - 1) * mo),
      ir = er * 0.8,
      lx = M.look[0] + (mood.look[0] - M.look[0]) * mo,
      ly = M.look[1] + (mood.look[1] - M.look[1]) * mo
    E.grp.position.set(ex, -ey, ez(ex, ey) + (7.5 - ez(ex, ey)) * face - er * 0.1)
    E.white.scale.set(er, er * open, er * 0.75)
    E.pupil.visible = E.glint.visible = lid < 0.85
    E.iris.visible = false
    E.iris.scale.set(ir, ir * open, er * 0.5)
    E.iris.position.set(lx * (er - ir) * 0.8, -ly * (er - ir) * 0.8 * open, er * 0.38)
    E.pupil.scale.set(pr * 1.25, pr * 1.25 * open, pr * 0.45)
    E.pupil.position.set(lx * (er - pr - 0.5), -ly * (er - pr - 0.5) * open, er * 0.62)
    E.glint.scale.setScalar(Math.max(0.5, pr * 0.28))
    E.glint.position.set(E.pupil.position.x + pr * 0.1, E.pupil.position.y + pr * 0.45, er * 0.85)
  }
  // the mouth: small and shut, or open and happy with a tongue
  const o = M.open + (mood.open - M.open) * mo,
    mw = 5 + 6 * o,
    mh = Math.min(1.4 + 7 * o, 1.4 + 7 * o * (1 - fit) + M.h * 0.3 * fit),
    my = (3.5 + 3.5 * mo - foy * mo) * (1 - fit) + M.h * 0.2 * fit
  // sunglasses cover the eyes
  glasses.visible = mood.glasses && mo > 0.5
  if (glasses.visible) {
    glasses.position.copy(eyes[0].grp.position)
    glasses.position.x = (eyes[0].grp.position.x + eyes[1].grp.position.x) / 2
    glasses.position.z += er * 0.8
    glasses.scale.setScalar(er / 5)
  }
  // a smile or frown is a curve; wide open it is the open mouth
  const curve = mo < 0.5 ? 0.85 : mood.smile * mo, // (shut, his mouth is a smile)
    arc = Math.abs(curve) > 0.05 && o < 0.5
  smileM.visible = arc
  if (arc) {
    smileM.rotation.z = curve > 0 ? Math.PI : 0
    smileM.scale.set(3.4 + 1.6 * Math.abs(curve), 1.4 + 1.4 * Math.abs(curve), 1)
    smileM.position.set(M.look[0] + fox * mo, -(my + 3 * (curve > 0 ? 0 : 1)), ez(0, my) + (7.4 - ez(0, my)) * face)
  }
  mouth.visible = o > (Math.abs(curve) > 0.05 ? 0.5 : 0.05)
  mouth.scale.set(mw / 2, mh / 2, 1.3)
  mouth.position.set(M.look[0] + fox * mo, -(my + mh / 2), ez(0, my) + (7.2 - ez(0, my)) * face - 0.4)
  tongue.visible = (o > 0.55 && Math.abs(curve) < 0.05) || (mood.tongue && mo > 0.5)
  tongue.scale.set(mw * 0.25, 1.7, 1)
  tongue.position.set(M.look[0] + fox * mo, -(my + mh - 1.4), ez(0, my) + (7.2 - ez(0, my)) * face + 0.2)
  // a character of the sheet puts on its own face; leaving it, his own colours come back
  const chr = M.lastF?.char && M.mo > 0.5 ? M.lastF.char : null
  if (chr) applyChar(FACE, chr, { eyes, mouth, tongue, smileM, t: now / 1000, er })
  else if (clearChar(FACE, { eyes, mouth, tongue, smileM })) paintKey = ''
}

/** Draw him, after the page (and the panels) are drawn. */
export function renderMorph(renderer) {
  if (!M.on || M.seen === 0) return
  aim()
  renderer.clearDepth()
  renderer.render(zs, zc)
}
