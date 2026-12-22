import * as THREE from 'three'
import { dirty, st } from './appState.js'
import { font, mw } from './drawPrimitives.js'
import { CONF, conf, confGeo } from './overlays.js'
import { DPR, fx, playG, SANS, T } from './renderCore.js'
import { reduced } from './settingsNetwork.js'
import { G, V } from './shared.js'
import { clamp } from './uiControls.js'

const confPts = new THREE.Points(
  confGeo,
  new THREE.PointsMaterial({
    size: 6,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthTest: false,
  }),
)

confPts.renderOrder = 2e7

confPts.frustumCulled = false

confPts.visible = false

fx.add(confPts)

const CCOL = ['#e8b84a', '#4f86e8', '#4ec27a', '#f59e0b', '#c084fc', '#f472b6'].map((c) => new THREE.Color(c))

export function burst(x, y, n = 40) {
  if (reduced()) return
  conf.live = true
  confPts.visible = true
  for (let i = 0; i < n; i++) {
    const k = conf.n % CONF
    conf.n++
    const a = Math.random() * Math.PI * 2,
      sp = 150 + Math.random() * 420
    conf.x[k] = x
    conf.y[k] = y
    conf.vx[k] = Math.cos(a) * sp
    conf.vy[k] = Math.sin(a) * sp - 260
    conf.life[k] = 1.3 + Math.random() * 0.8
    conf.s[k] = Math.floor(Math.random() * CCOL.length)
  }
}

export function updateConfetti(dt) {
  if (!conf.live) return
  let any = false
  const pos = confGeo.attributes.position.array,
    col = confGeo.attributes.color.array
  for (let k = 0; k < CONF; k++) {
    if (conf.life[k] > 0) {
      conf.life[k] -= dt
      conf.vy[k] += 900 * dt
      conf.vx[k] *= 0.992
      conf.x[k] += conf.vx[k] * dt
      conf.y[k] += conf.vy[k] * dt
    }
    const alive = conf.life[k] > 0
    if (alive) any = true
    pos[k * 3] = alive ? conf.x[k] : -9999
    pos[k * 3 + 1] = alive ? -conf.y[k] : 0
    pos[k * 3 + 2] = 0
    const c = CCOL[conf.s[k]]
    col[k * 3] = c.r
    col[k * 3 + 1] = c.g
    col[k * 3 + 2] = c.b
  }
  confGeo.attributes.position.needsUpdate = true
  confGeo.attributes.color.needsUpdate = true
  conf.live = any
  confPts.visible = any
}

const ptrMat = new THREE.ShaderMaterial({
  transparent: true,
  depthTest: false,
  uniforms: {
    uS: { value: new THREE.Vector2(1, 1) },
    uBox: { value: new THREE.Vector4(0, 0, 13, 13) },
    uR: { value: 13 },
    uCol: { value: new THREE.Color('#e8b84a') },
    uA: { value: 0 },
    uP: { value: 0 },
    uTr: { value: Array.from({ length: 14 }, () => new THREE.Vector3()) },
    uTn: { value: 0 },
    uMix: { value: 0 },
  },
  vertexShader:
    'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec2 vUv; uniform vec2 uS; uniform vec4 uBox; uniform float uR, uA, uP, uMix; uniform vec3 uCol; uniform vec3 uTr[14]; uniform float uTn;
  float sdb(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
  void main(){ vec2 p=vec2(vUv.x*uS.x,(1.-vUv.y)*uS.y); float d=sdb(p-uBox.xy,uBox.zw,uR); float ring=smoothstep(1.7,.2,abs(d)); float fill=smoothstep(.5,-1.,d)*(.03+.035*uMix); float halo=exp(-max(d,0.)/9.)*.10*(1.-uMix*.4);
    float a=(ring*.95+fill+halo)*uA; float tr=0.; for(int i=0;i<14;i++){ if(float(i)>=uTn) break; vec3 t=uTr[i]; float dd=length(p-t.xy); tr=max(tr,smoothstep(t.z,t.z*.35,dd)*(1.-float(i)/uTn)*.55); } a=max(a,tr*uA); gl_FragColor=vec4(uCol,a); }`,
})

const ptrMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ptrMat)

ptrMesh.renderOrder = 1e6

ptrMesh.frustumCulled = false

fx.add(ptrMesh)

export function updatePointer(_dt, _now) {
  ptrMesh.visible = false
  return
}

const heroScene = new THREE.Scene(),
  heroCam = new THREE.PerspectiveCamera(35, 1, 0.1, 50)

heroCam.position.z = 5.6

heroScene.add(new THREE.AmbientLight(0xffffff, 0.7))

const dl = new THREE.DirectionalLight(0xffe8d6, 2.4)

dl.position.set(3, 4, 5)

heroScene.add(dl)

const dl2 = new THREE.PointLight(0x4f86e8, 6, 12)

dl2.position.set(-3, -2, 3)

heroScene.add(dl2)

const knot = new THREE.Mesh(
  new THREE.TorusKnotGeometry(0.9, 0.3, 180, 28, 2, 3),
  new THREE.MeshStandardMaterial({ color: 0xd97757, metalness: 0.55, roughness: 0.28 }),
)

heroScene.add(knot)

const cage = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1.35, 1),
  new THREE.MeshBasicMaterial({ color: 0x8c8a84, wireframe: true, transparent: true, opacity: 0.25 }),
)

heroScene.add(cage)

export function renderHeroes(t) {
  if (!st.heroes.length || st.play || st.modal) return
  knot.rotation.set(t * 0.4 + (st.mouse[1] / V.H - 0.5) * 1.2, t * 0.55 + (st.mouse[0] / V.W - 0.5) * 1.6, 0)
  cage.rotation.set(-t * 0.2, t * 0.25, 0)
  V.renderer.setScissorTest(true)
  st.heroes.forEach((h) => {
    if (h.y + h.h < 44 || h.y > V.H) return
    const vy = V.H - (h.y + h.h)
    V.renderer.setViewport(h.x, vy, h.w, h.h)
    V.renderer.setScissor(h.x, vy, h.w, h.h)
    V.renderer.clearDepth()
    V.renderer.render(heroScene, heroCam)
  })
  V.renderer.setScissorTest(false)
  V.renderer.setViewport(0, 0, V.W, V.H)
}

/* ---------- Zod Play: physics cards + pixel particles ---------- */
export const play = { bodies: [], grab: null, live: 0, shift: false, lastTap: 0 }

const MAXP = 9000,
  P = {
    n: 0,
    x: new Float32Array(MAXP),
    y: new Float32Array(MAXP),
    vx: new Float32Array(MAXP),
    vy: new Float32Array(MAXP),
    hx: new Float32Array(MAXP),
    hy: new Float32Array(MAXP),
    own: new Int32Array(MAXP),
    mode: new Uint8Array(MAXP),
    g: new Float32Array(MAXP),
  }

const pGeo = new THREE.BufferGeometry()

pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3))

pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3))

const pPts = new THREE.Points(
  pGeo,
  new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, depthTest: false }),
)

pPts.renderOrder = 1e6 + 5

pPts.frustumCulled = false

playG.add(pPts)

function cardTexture(b) {
  const pw = Math.ceil(b.w * DPR),
    ph = Math.ceil(b.h * DPR),
    c = document.createElement('canvas')
  c.width = pw
  c.height = ph
  const g = c.getContext('2d')
  g.scale(DPR, DPR)
  g.fillStyle = T('#262625')
  g.beginPath()
  g.roundRect(0.5, 0.5, b.w - 1, b.h - 1, 11)
  g.fill()
  g.strokeStyle = T('#454543')
  g.lineWidth = 1
  g.stroke()
  g.fillStyle = b.col
  g.beginPath()
  g.roundRect(10, 12, 4, b.h - 24, 2)
  g.fill()
  g.font = font(14.5, 500, SANS)
  g.textBaseline = 'middle'
  g.fillStyle = T('#ecebe5')
  g.fillText(b.label, 26, b.h / 2 - 7)
  g.font = font(11.5, 400, SANS)
  g.fillStyle = T('#8c8a84')
  g.fillText(b.tag, 26, b.h / 2 + 11)
  b.canvas = c
  return c
}

export function resetPlay() {
  playG.children
    .filter((o) => o.userData.card)
    .forEach((o) => {
      playG.remove(o)
      o.geometry.dispose()
      o.material.map.dispose()
      o.material.dispose()
    })
  P.n = 0
  play.bodies = []
  const cols = ['#e8b84a', '#4f86e8', '#4ec27a', '#f59e0b', '#c084fc', '#f472b6']
  V.convs
    .filter((c) => !c.parent)
    .slice(0, 14)
    .forEach((c, i) => {
      let label = c.title
      while (mw(label, 14.5, 500) > 300 && label.length > 4) label = label.slice(0, -2)
      if (label !== c.title) label += '…'
      const b = {
        label,
        tag: c.g === 0 ? 'routine' : 'chat',
        col: cols[i % cols.length],
        w: Math.max(170, Math.ceil(mw(label, 14.5, 500)) + 52),
        h: 52,
        x: V.W * 0.2 + Math.random() * V.W * 0.6,
        y: -60 - i * 78,
        vx: (Math.random() - 0.5) * 220,
        vy: 0,
        ang: 0,
        sq: 0,
        dust: 0,
        id: c.id,
      }
      cardTexture(b)
      const tex = new THREE.CanvasTexture(b.canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.generateMipmaps = false
      tex.minFilter = THREE.LinearFilter
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(b.w, b.h),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }),
      )
      m.userData.card = true
      m.renderOrder = 1e6 + i
      m.frustumCulled = false
      playG.add(m)
      b.mesh = m
      play.bodies.push(b)
    })
}

export function startPlay() {
  st.play = true
  st.modal = null
  st.menu = null
  resetPlay()
  dirty()
}

export function stopPlay() {
  st.play = false
  playG.children
    .filter((o) => o.userData.card)
    .forEach((o) => {
      o.visible = false
    })
  P.n = 0
  play.grab = null
  dirty()
}

export function dust(b, melt) {
  if (b.dust) return
  b.dust = melt ? 2 : 1
  b.mesh.visible = false
  b.t = 0
  const c = b.canvas,
    S_ = 6,
    ctx = c.getContext('2d'),
    sw = Math.ceil(b.w),
    sh = Math.ceil(b.h)
  const px = ctx.getImageData(0, 0, c.width, c.height).data
  for (let gy = 0; gy < sh; gy += S_)
    for (let gx = 0; gx < sw; gx += S_) {
      if (P.n >= MAXP) return
      const ix = Math.min(c.width - 1, Math.floor((gx + 3) * DPR)),
        iy = Math.min(c.height - 1, Math.floor((gy + 3) * DPR)),
        o = (iy * c.width + ix) * 4
      if (px[o + 3] < 40) continue
      const k = P.n++
      P.own[k] = play.bodies.indexOf(b)
      P.mode[k] = melt ? 2 : 0
      P.hx[k] = b.x - b.w / 2 + gx + 3
      P.hy[k] = b.y - b.h / 2 + gy + 3
      P.x[k] = P.hx[k]
      P.y[k] = P.hy[k]
      const col = pGeo.attributes.color.array
      col[k * 3] = px[o] / 255
      col[k * 3 + 1] = px[o + 1] / 255
      col[k * 3 + 2] = px[o + 2] / 255
      if (melt) {
        P.vx[k] = (Math.random() - 0.5) * 40
        P.vy[k] = 10 + Math.random() * 60
        P.g[k] = 700 + Math.random() * 600
      } else {
        const dx = P.x[k] - b.x,
          dy = P.y[k] - b.y,
          d = Math.hypot(dx, dy) + 1,
          sp = 250 + Math.random() * 650
        P.vx[k] = (dx / d) * sp + b.vx * 0.5
        P.vy[k] = (dy / d) * sp - 300 - Math.random() * 300
        P.g[k] = 2400
      }
    }
}

function reform(b) {
  for (let k = 0; k < P.n; k++) if (P.own[k] === play.bodies.indexOf(b)) P.mode[k] = 1
  b.dust = 3
}

export function playStep(dt) {
  const B = play.bodies
  let _alive = 0
  for (let it = 0; it < 2; it++) {
    const h = dt / 2
    B.forEach((b) => {
      if (b.dust) return
      if (play.grab && play.grab.b === b) {
        const tx = st.mouse[0] - play.grab.ox,
          ty = st.mouse[1] - play.grab.oy
        b.vx = clamp((tx - b.x) * 28, -4000, 4000)
        b.vy = clamp((ty - b.y) * 28, -4000, 4000)
        b.x += b.vx * h
        b.y += b.vy * h
      } else {
        b.vy += 2400 * h
        b.x += b.vx * h
        b.y += b.vy * h
        b.vx *= 1 - 0.4 * h
      }
      if (b.x - b.w / 2 < 0) {
        b.x = b.w / 2
        b.vx = Math.abs(b.vx) * 0.3
      }
      if (b.x + b.w / 2 > V.W) {
        b.x = V.W - b.w / 2
        b.vx = -Math.abs(b.vx) * 0.3
      }
      if (b.y + b.h / 2 > V.H) {
        b.y = V.H - b.h / 2
        if (b.vy > 220) b.sq = Math.min(0.3, b.vy / 4500)
        b.vy = -b.vy * 0.18
        b.vx *= 0.9
        if (Math.abs(b.vy) < 60) b.vy = 0
      }
    })
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < B.length; i++)
        for (let j = i + 1; j < B.length; j++) {
          const a = B[i],
            c = B[j]
          if (a.dust || c.dust) continue
          const dx = c.x - a.x,
            dy = c.y - a.y,
            ox = (a.w + c.w) / 2 - Math.abs(dx),
            oy = (a.h + c.h) / 2 - Math.abs(dy)
          if (ox <= 0 || oy <= 0) continue
          const ga = play.grab && play.grab.b === a,
            gc = play.grab && play.grab.b === c,
            wa = gc ? 1 : ga ? 0 : 0.5,
            wc = 1 - wa
          if (oy < ox) {
            const s = Math.sign(dy) || 1
            a.y -= s * oy * wa
            c.y += s * oy * wc
            const rv = (c.vy - a.vy) * s
            if (rv < 0) {
              const t_ = rv * 0.15
              a.vy += t_ * s * wa
              c.vy -= t_ * s * wc
              if (!ga) a.vy = s > 0 ? Math.min(a.vy, 0) * 0.2 : a.vy
              if (!gc) c.vy = s < 0 ? Math.min(c.vy, 0) * 0.2 : c.vy
              if (Math.abs(rv) > 400) (s > 0 ? a : c).sq = 0.12
            }
          } else {
            const s = Math.sign(dx) || 1
            a.x -= s * ox * wa
            c.x += s * ox * wc
            const t_ = (c.vx - a.vx) * 0.5
            a.vx += t_
            c.vx -= t_
          }
        }
  }
  B.forEach((b, _i) => {
    if (b.dust === 3 || b.dust === 1 || b.dust === 2) {
      /* handled below */
    }
    const tgt = clamp(b.vx * 0.0009, -0.35, 0.35)
    b.ang += (tgt - b.ang) * Math.min(1, dt * 10)
    b.sq *= Math.exp(-dt * 11)
    b.mesh.position.set(b.x, -b.y, 0)
    b.mesh.rotation.z = -b.ang
    b.mesh.scale.set(1 + b.sq * 0.6, 1 - b.sq, 1)
  })
  // particles
  const pos = pGeo.attributes.position.array
  _alive = 0
  const ownerLeft = {}
  for (let k = 0; k < P.n; k++) {
    const m = P.mode[k]
    ownerLeft[P.own[k]] = (ownerLeft[P.own[k]] || 0) + 1
    if (m === 1) {
      P.vx[k] *= Math.exp(-dt * 6)
      P.vy[k] *= Math.exp(-dt * 6)
      P.x[k] += (P.hx[k] - P.x[k]) * Math.min(1, dt * 7) + P.vx[k] * dt
      P.y[k] += (P.hy[k] - P.y[k]) * Math.min(1, dt * 7) + P.vy[k] * dt
    } else {
      P.vy[k] += P.g[k] * dt
      P.x[k] += P.vx[k] * dt
      P.y[k] += P.vy[k] * dt
      if (P.y[k] > V.H - 3) {
        P.y[k] = V.H - 3
        P.vy[k] *= -0.35
        P.vx[k] *= 0.85
      }
      if (P.x[k] < 0 || P.x[k] > V.W) {
        P.vx[k] *= -0.5
        P.x[k] = clamp(P.x[k], 0, V.W)
      }
      if (m === 0) {
        /* timed in owner loop */
      }
    }
    pos[k * 3] = P.x[k]
    pos[k * 3 + 1] = -P.y[k]
    pos[k * 3 + 2] = 0
  }
  B.forEach((b, i) => {
    if (b.dust === 1) {
      b.t += dt
      if (b.t > 1.5) reform(b)
    }
    if (b.dust === 2 && !(play.shift && play.down)) reform(b)
    if (b.dust === 3) {
      let done = true
      for (let k = 0; k < P.n; k++)
        if (P.own[k] === i && (Math.abs(P.x[k] - P.hx[k]) > 1.5 || Math.abs(P.y[k] - P.hy[k]) > 1.5)) {
          done = false
          break
        }
      if (done) {
        for (let k = P.n - 1; k >= 0; k--) if (P.own[k] === i) removeP(k)
        b.dust = 0
        b.vx = b.vy = 0
        b.mesh.visible = true
        b.sq = 0.16
      }
    }
  })
  play.live = P.n
  pGeo.setDrawRange(0, P.n)
  pGeo.attributes.position.needsUpdate = true
  pGeo.attributes.color.needsUpdate = true
}

function removeP(k) {
  const last = --P.n
  if (k === last) return
  const col = pGeo.attributes.color.array
  ;['x', 'y', 'vx', 'vy', 'hx', 'hy', 'own', 'mode', 'g'].forEach((a) => {
    P[a][k] = P[a][last]
  })
  col[k * 3] = col[last * 3]
  col[k * 3 + 1] = col[last * 3 + 1]
  col[k * 3 + 2] = col[last * 3 + 2]
}

Object.assign(G, { burst, play, stopPlay })
