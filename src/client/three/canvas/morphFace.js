// ── What a character wears and how its face goes ──────────────────────────────────────────────────────────────────────────────────────────
// Morph's own eyes stay on every character (the cream eyes with their iris ring, black pupil and glint: morph.js draws them). A character's face then
// changes only through what the sheet has besides eyes: eyes closed as a happy or sleepy line, a wink, heavy lids, a spiral gaze, and the mouth (a
// black smile or frown, a red open mouth, a small O, a flat line, a smile with a pink tongue, a grin with teeth); and it wears an accessory: sunglasses,
// a crown, a party hat, a bow, a sprout or a halo. applyChar lays all of it over the meshes morph.js has; clearChar puts everything back.
import * as THREE from 'three'

const BLACK = '#121212',
  RED = '#ee3b45',
  PINK = '#ff7d8d'

const mat = (hex, o = {}) =>
    new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.4,
      metalness: 0.05,
      transparent: true,
      depthTest: false,
      ...o,
    }),
  put = (m, order) => {
    m.renderOrder = order
    return m
  },
  ball = new THREE.SphereGeometry(1, 16, 12)

// the accessories, each in a group centred on the head (y up); `top` is where a silhouette's crown is, `chin` where its bottom is
const ACC = {
  shades() {
    const g = new THREE.Group(),
      m = mat('#101010', { roughness: 0.2, metalness: 0.4, opacity: 0.96 })
    for (const sx of [-1, 1]) {
      const l = put(new THREE.Mesh(ball, m), 9)
      l.position.x = sx * 6.5
      l.scale.set(6.6, 4.6, 1.6)
      g.add(l)
    }
    const b = put(new THREE.Mesh(new THREE.BoxGeometry(5, 1, 1), m), 9)
    b.position.y = 1.4
    g.add(b)
    g.userData.where = 'eyes'
    return g
  },
  crown() {
    const g = new THREE.Group(),
      m = mat('#f2c230', { metalness: 0.7, roughness: 0.25 })
    g.add(put(new THREE.Mesh(new THREE.CylinderGeometry(8, 8.4, 4.4, 20, 1, true), m), 9))
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2,
        c = put(new THREE.Mesh(new THREE.ConeGeometry(2, 6.5, 8), m), 9)
      c.position.set(Math.cos(a) * 7, 5, Math.sin(a) * 7)
      g.add(c)
    }
    g.userData.where = 'top'
    return g
  },
  partyHat() {
    const g = new THREE.Group(),
      cone = put(new THREE.Mesh(new THREE.ConeGeometry(8, 18, 20), mat('#e0463c')), 9),
      pom = put(new THREE.Mesh(ball, mat('#f2c230')), 10),
      band = put(new THREE.Mesh(new THREE.TorusGeometry(6, 1, 8, 20), mat('#ffffff')), 10)
    cone.position.y = 9
    pom.scale.setScalar(2.2)
    pom.position.y = 18.5
    band.rotation.x = Math.PI / 2
    band.position.y = 3.5
    g.add(cone, pom, band)
    g.rotation.z = -0.14
    g.userData.where = 'top'
    return g
  },
  bow() {
    const g = new THREE.Group(),
      m = mat('#ec5fa0')
    for (const sx of [-1, 1]) {
      const w = put(new THREE.Mesh(new THREE.ConeGeometry(5, 9, 14), m), 9)
      w.rotation.z = (sx * Math.PI) / 2
      w.position.x = sx * 4.6
      g.add(w)
    }
    const k = put(new THREE.Mesh(ball, mat('#b83a78')), 10)
    k.scale.setScalar(2.6)
    g.add(k)
    g.userData.where = 'chin'
    return g
  },
  sprout() {
    const g = new THREE.Group(),
      stem = put(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 9, 8), mat('#3f8f3a')), 9)
    stem.position.y = 4.5
    g.add(stem)
    for (const sx of [-1, 1]) {
      const l = put(new THREE.Mesh(ball, mat('#5cc24f')), 10)
      l.scale.set(4.8, 2.6, 1.3)
      l.position.set(sx * 4, 9 + (sx > 0 ? -1 : 1), 0)
      l.rotation.z = sx * 0.5
      g.add(l)
    }
    g.userData.where = 'top'
    return g
  },
  halo() {
    const g = new THREE.Group(),
      r = put(
        new THREE.Mesh(
          new THREE.TorusGeometry(7, 0.9, 8, 28),
          mat('#ffe27a', { opacity: 0.95, emissive: '#ffd34a', emissiveIntensity: 0.5 }),
        ),
        9,
      )
    r.rotation.x = Math.PI / 2.4
    r.position.y = 6
    g.add(r)
    g.userData.where = 'top'
    return g
  },
}

export const ACC_NAMES = Object.keys(ACC)

const bar = (hex, order) => {
  const m = put(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat(hex)), order)
  m.visible = false
  return m
}

export function makeFace(head) {
  const F = { active: false, acc: {}, teeth: bar('#ffffff', 5) }
  for (const k in ACC) {
    F.acc[k] = ACC[k]()
    F.acc[k].visible = false
    head.add(F.acc[k])
  }
  head.add(F.teeth)
  return F
}

const hide = (F) => {
  F.teeth.visible = false
  for (const k in F.acc) F.acc[k].visible = false
}

/** Back to being himself. Returns true if a character's face had been showing (so his own colours must be restored). */
export function clearChar(F, M) {
  if (!F.active) return false
  F.active = false
  hide(F)
  M.mouth.visible = M.tongue.visible = M.smileM.visible = false
  return true
}

/** Lay a character's face over the meshes: `spec` is { eyes, mouth, acc, half (how high its crown is, in head px) }; `M`: the meshes and { t, blink, er }. */
export function applyChar(F, spec, M) {
  F.active = true
  hide(F)
  const { eyes, mouth, tongue, smileM } = M,
    shut = (E) => {
      E.white.scale.y = Math.max(0.5, M.er * 0.13)
      E.pupil.visible = E.glint.visible = E.iris.visible = false
    }
  // eyes: his own, closed as a line for happy, sleepy and a wink, heavy-lidded for lids and grumpy, circling for the spiral
  eyes.forEach((E, i) => {
    if (spec.eyes === 'happy' || spec.eyes === 'sleepy' || (spec.eyes === 'wink' && i === 1)) shut(E)
    else if (spec.eyes === 'lids' || spec.eyes === 'grumpy') E.white.scale.y *= 0.6
    else if (spec.eyes === 'spiral') {
      const a = M.t * 8 + i * 2
      E.pupil.position.x = Math.cos(a) * M.er * 0.4
      E.pupil.position.y = Math.sin(a) * M.er * 0.4
      E.iris.position.x = E.pupil.position.x * 0.6
      E.iris.position.y = E.pupil.position.y * 0.6
    }
  })
  // the accessory
  const A = F.acc[spec.acc]
  if (A) {
    A.visible = true
    const where = A.userData.where,
      e0 = eyes[0].grp.position
    A.position.set(
      0,
      where === 'top' ? spec.half - 1 : where === 'chin' ? -spec.half + 3 : e0.y,
      where === 'eyes' ? e0.z + M.er * 0.9 : 7,
    )
    A.scale.setScalar(where === 'eyes' ? M.er / 5.2 : 1)
  }
  // the mouth
  const my = -9,
    mz = (eyes[0].grp.position.z || 9) - 1
  smileM.visible = mouth.visible = tongue.visible = false
  smileM.material.color.set(BLACK)
  mouth.material.color.set(RED)
  tongue.material.color.set(PINK)
  const curve = (frown) => {
    smileM.visible = true
    smileM.rotation.z = frown ? 0 : Math.PI
    smileM.scale.set(6.4, 3.2, 1)
    smileM.position.set(0, frown ? my - 1.5 : my + 2.2, mz + 1)
  }
  const oval = (w, h, y) => {
    mouth.visible = true
    mouth.scale.set(w, h, 1.2)
    mouth.position.set(0, y, mz)
  }
  switch (spec.mouth) {
    case 'smile':
      curve(false)
      break
    case 'frown':
      curve(true)
      break
    case 'open':
      oval(4.6, 3.2, my + 0.5)
      tongue.visible = true
      tongue.scale.set(2.4, 1.2, 1)
      tongue.position.set(0, my - 1, mz + 1)
      break
    case 'oh':
      oval(2.1, 2.9, my)
      break
    case 'flat':
      oval(3.6, 0.55, my)
      mouth.material.color.set(BLACK)
      break
    case 'tongue':
      curve(false)
      tongue.visible = true
      tongue.scale.set(1.9, 2.4, 1)
      tongue.position.set(1.6, my - 2.4, mz + 1)
      break
    case 'teeth':
      oval(4.6, 3.1, my)
      F.teeth.visible = true
      F.teeth.scale.set(5.4, 1, 0.8)
      F.teeth.position.set(0, my + 1.5, mz + 1.4)
      break
    default:
  }
}
