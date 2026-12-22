// ── Morph the cat: gravity, perches and play ──────────────────────────────────────────────────────────────────────────────────────────────
// When the pointer has been still a while (or is away) he stops keeping it company and lives like a cat. He has real physics: he falls under gravity and
// lands on whatever is below him, the tops of buttons, rows and cards (or the bottom of the window), with a squash and a small bounce; he runs along them
// and hops between them in arcs worked out to land where he means to. What he does:
//   sit      looks about, blinks slowly                     hop      crouches, then springs up (or down) to another perch
//   stalk    crouches low and creeps toward the pointer, wiggles his bottom, then POUNCES on it
//   zoomies  runs wildly to and fro with little leaps       stretch  stretches out long, squinting
//   play     chases a toy (a ball, yarn, a cube, a toy mouse, a laser dot), bats it, chases it again        sleep    curls up flat, eyes shut, breathing, until the pointer moves
// This file decides and moves him (catThink each frame, catStep in small physics slices); morph.js draws him with what it says (`cat.low`, `cat.wide`,
// `cat.lid`, `cat.big`, `cat.open`, `cat.lookAt`, `cat.toy`).
import { V } from './shared.js'

const G = 1050, // gravity, pixels per second squared
  rnd = (a, b) => a + Math.random() * (b - a),
  clamp = (v, a, b) => Math.max(a, Math.min(b, v))

export const cat = {
  on: false,
  mode: 'sit',
  t0: 0,
  until: 0,
  ground: false, // standing on something
  walk: null, // the speed he is trying to walk at (null: not walking)
  low: 0, // crouched (0 to 1): shorter and wider
  wide: 0, // stretched out wide
  lid: 0, // how far he shuts his eyes (held, on top of blinks)
  big: 1, // eye size
  open: null, // mouth (null: as usual)
  lookAt: null, // where he looks [x, y], or null
  formR: null, // his feet's height while he is a form (set by morph.js)
  toy: null, // the toy: { kind, x, y, vx, vy, r, rot, tx, ty, at }
  idle: 0, // when he last did something that was not sitting
  target: null, // a hop's landing place, the prey's place
  launched: 0,
  bats: 0,
}

/** Everything he can stand on: the tops of things on the screen, and the bottom of the window. Looked up about ten times a second. */
let plats = [],
  platsAt = 0
function perches(now) {
  if (now - platsAt < 100) return plats
  platsAt = now
  plats = [{ x: 0, w: V.W, y: V.H - 4 }]
  for (const r of V.regions)
    if (r.w >= 36 && r.w <= 900 && r.h >= 14 && r.y > 56 && r.y < V.H - 30) plats.push({ x: r.x, w: r.w, y: r.y })
  return plats
}
const floorUnder = (x, below, now) => {
  let best = V.H - 4
  for (const p of perches(now)) if (x >= p.x - 3 && x <= p.x + p.w + 3 && p.y >= below - 2 && p.y < best) best = p.y
  return best
}

/** How big he is on the screen (half his height), for his feet. */
const feetOf = (M) => cat.formR ?? M.h * 0.66

function setMode(mode, now, ms) {
  cat.mode = mode
  cat.t0 = now
  cat.until = now + ms
  cat.walk = null
  cat.open = null
  cat.big = 1
  cat.lid = 0
  cat.target = null
}

/** A jump from where he is to a place: the speed to leave at, so that gravity brings him there in `T` seconds. */
function launch(M, tx, ty, T) {
  M.vx = (tx - M.x) / T
  M.vy = (ty - M.y - 0.5 * G * T * T) / T
  cat.ground = false
  cat.launched = performance.now()
  M.jvy += 0.45 // stretches a little as he leaves the ground
}

/** Decide what he does. Returns true while he is being a cat (morph.js then lets physics move him instead of following the pointer). */
export function catThink(M, ctx, dt, now) {
  const want = !ctx.inWin || ctx.still > 6000
  if (!want) {
    if (cat.on)
      Object.assign(cat, {
        on: false,
        toy: null,
        low: 0,
        wide: 0,
        lid: 0,
        big: 1,
        open: null,
        lookAt: null,
        walk: null,
      })
    return false
  }
  if (!cat.on) {
    cat.on = true
    setMode('sit', now, rnd(800, 1800))
    cat.idle = now
  }
  const px = ctx.inWin ? ctx.mx : null,
    py = ctx.my,
    R = feetOf(M)
  // the pointer moving (or a click), anything that wakes him, is handled by morph.js ending the cat's turn; a form no longer holds him still: he hops, stalks and plays as a character too
  if (cat.toy) toyStep(cat.toy, dt, now)
  const left = cat.until - now,
    nearFloor = cat.ground
  cat.lookAt = px !== null ? [px, py] : null
  switch (cat.mode) {
    case 'sit': {
      cat.low = 0.05
      cat.wide = 0
      if (cat.toy) cat.lookAt = [cat.toy.x, cat.toy.y]
      if (left < 0 && nearFloor) {
        const r = Math.random()
        cat.idle = now
        if (px !== null && r < 0.3) setMode('stalk', now, 4500)
        else if (r < 0.5) pickHop(M, now)
        else if (r < 0.62) setMode('zoomies', now, 3000)
        else if (r < 0.74) setMode('stretch', now, 1500)
        else if (r < 0.9 || cat.toy) startPlay(M, now)
        else setMode('sleep', now, rnd(6000, 14000))
        if (cat.mode === 'sit') setMode('sit', now, rnd(1200, 3000))
      }
      break
    }
    case 'hop': {
      // crouch, then spring; once he is in the air he just flies, and when he lands he sits
      if (nearFloor && !cat.launched) {
        cat.low = clamp((now - cat.t0) / 260, 0, 1)
        if (now - cat.t0 > 280 && cat.target) {
          launch(M, cat.target[0], cat.target[1], cat.target[2])
          cat.launched = now
        }
      } else if (cat.launched && nearFloor && now - cat.launched > 160) {
        cat.launched = 0
        setMode('sit', now, rnd(900, 2200))
      } else cat.low = 0
      if (now - cat.t0 > 3500) setMode('sit', now, 800)
      break
    }
    case 'stalk': {
      // low, creeping toward the pointer; then a wiggle of the bottom; then the pounce
      cat.low = 1
      cat.big = 1.25
      cat.lookAt = px !== null ? [px, py] : null
      if (px === null) {
        setMode('sit', now, 800)
        return true
      }
      const dx = px - M.x
      if (cat.target === null && Math.abs(dx) > 150 && left > 0) cat.walk = Math.sign(dx) * 70
      else {
        cat.walk = 0
        if (cat.target === null) cat.target = now + 600 // the wiggle starts
        const w = now - (cat.target - 600)
        M.jvx += Math.sin(w / 38) * 2.2 * dt * 60
        if (now >= cat.target) {
          cat.low = 0
          cat.open = 0.9
          cat.launched = now
          launch(M, px, clamp(py, 70, V.H - 30), 0.75)
          cat.mode = 'pounce'
          cat.t0 = now
          cat.until = now + 1600
        }
      }
      break
    }
    case 'pounce': {
      cat.low = 0
      cat.big = 1.3
      cat.open = 0.9
      cat.lookAt = px !== null ? [px, py] : null
      if (nearFloor && now - cat.t0 > 200) setMode('sit', now, rnd(1200, 2500))
      if (left < 0) setMode('sit', now, 800)
      break
    }
    case 'zoomies': {
      // wild running with little leaps, and the eyes wide
      cat.big = 1.25
      cat.open = 0.7
      cat.low = 0.2
      const dir = Math.floor((now - cat.t0) / 700) % 2 ? -1 : 1
      cat.walk = dir * 300
      cat.lookAt = null
      if (nearFloor && Math.random() < 0.05) {
        M.vy = -300
        cat.ground = false
        M.jvy += 0.3
      }
      if (M.x < 30) M.vx = Math.abs(M.vx)
      if (M.x > V.W - 30) M.vx = -Math.abs(M.vx)
      if (left < 0) setMode('sit', now, rnd(1200, 2400))
      break
    }
    case 'stretch': {
      const k = Math.sin(clamp((now - cat.t0) / 1500, 0, 1) * Math.PI)
      cat.wide = k
      cat.low = 0.35 * k
      cat.lid = 0.7 * k
      if (left < 0) setMode('sit', now, rnd(1000, 2200))
      break
    }
    case 'play': {
      // chase the toy and bat it: he runs to it, and when he is beside it he swats it (the laser dot he pounces on, and it dashes away)
      const b = cat.toy
      if (!b) {
        setMode('sit', now, 800)
        return true
      }
      cat.lookAt = [b.x, b.y]
      cat.big = 1.2
      const dx = b.x - M.x
      cat.walk = Math.abs(dx) > 14 ? Math.sign(dx) * clamp(Math.abs(dx) * 3, 120, 520) : 0
      if (b.kind === 'dot' && Math.abs(dx) < 150 && nearFloor && now - cat.t0 > 500) {
        cat.open = 0.9
        launch(M, b.x, clamp(b.y, 70, V.H - 30), 0.7)
        b.at = 0 // it dashes away at once
        cat.bats++
        cat.t0 = now
      } else if (Math.abs(dx) < 22 && Math.abs(b.y - M.y) < 46 && nearFloor && now - cat.t0 > 300 && b.kind !== 'dot') {
        swat(b)
        M.vy = -230
        cat.ground = false
        cat.open = 0.8
        cat.bats++
        cat.t0 = now
      }
      if (cat.bats > 4) {
        cat.bats = 0
        setMode('sit', now, rnd(1000, 2000))
      }
      if (left < 0) setMode('sit', now, 800)
      break
    }
    case 'sleep': {
      cat.low = 1
      cat.wide = 0.5
      cat.lid = 1
      cat.lookAt = null
      cat.walk = 0
      if (left < 0) setMode('stretch', now, 1500)
      break
    }
    default:
      setMode('sit', now, 1000)
  }
  void R
  return true
}

/** A hop to another perch: one on the screen near him, reachable (not too high), landing on top of it. */
function pickHop(M, now) {
  const R = feetOf(M),
    cands = perches(now).filter(
      (p) =>
        Math.abs(p.x + p.w / 2 - M.x) < 320 &&
        p.y > 70 &&
        p.y > M.y + R - 230 &&
        p.y !== floorUnder(M.x, M.y + R - 2, now),
    )
  if (!cands.length) return setMode('sit', now, 1500)
  const p = cands[Math.floor(Math.random() * cands.length)],
    tx = clamp(p.x + rnd(0.2, 0.8) * p.w, 20, V.W - 20),
    ty = p.y - R,
    T = clamp(0.85 + Math.abs(tx - M.x) / 700, 0.85, 1.35)
  setMode('hop', now, 4000)
  cat.launched = 0
  cat.target = [tx, ty, T]
}

const KINDS = ['ball', 'yarn', 'cube', 'mouse', 'dot']

function startPlay(M, now) {
  if (!cat.toy) {
    const kind = KINDS[Math.floor(Math.random() * KINDS.length)],
      x = clamp(M.x + rnd(-260, 260), 30, V.W - 30)
    cat.toy = {
      kind,
      x,
      y: Math.max(60, M.y - 200),
      vx: rnd(-80, 80),
      vy: 0,
      r: TOYS[kind].r,
      rot: 0,
      tx: x,
      ty: M.y,
      at: 0,
      dir: 1,
    }
  }
  cat.bats = 0
  setMode('play', now, 10000)
}

/** The toys: size, how they fall (g), bounce, how much speed they keep sliding. */
const TOYS = {
  ball: { r: 4.5, g: 0.8, bounce: 0.68, keep: 0.97 },
  yarn: { r: 6, g: 0.9, bounce: 0.35, keep: 0.99 },
  cube: { r: 5, g: 1, bounce: 0.3, keep: 0.9 },
  mouse: { r: 5, g: 1, bounce: 0.2, keep: 0.8 },
  dot: { r: 2.4, g: 0, bounce: 0, keep: 1 },
}

/** Hit a toy away: each kind goes its own way. */
function swat(b) {
  const side = Math.random() < 0.5 ? -1 : 1
  if (b.kind === 'mouse') {
    b.vx = side * rnd(260, 420)
    b.vy = -rnd(120, 220) // it runs for its life
  } else if (b.kind === 'cube') {
    b.vx = side * rnd(220, 380)
    b.vy = -rnd(200, 340)
    b.vr = side * 8
  } else if (b.kind === 'yarn') {
    b.vx = side * rnd(340, 520)
    b.vy = -rnd(120, 260)
  } else {
    b.vx = side * rnd(260, 520)
    b.vy = -rnd(280, 560)
  }
}

/** One slice of the toy's life. */
function toyStep(b, dt, now) {
  const K = TOYS[b.kind]
  if (b.kind === 'dot') {
    // a laser dot: it slides about, and dashes somewhere new every second or so (and at once when he gets near)
    if (now > b.at) {
      b.at = now + rnd(700, 1600)
      b.tx = clamp(b.x + rnd(-280, 280), 30, V.W - 30)
      b.ty = clamp(b.y + rnd(-140, 140), 80, V.H - 30)
    }
    b.x += (b.tx - b.x) * Math.min(1, dt * 7)
    b.y += (b.ty - b.y) * Math.min(1, dt * 7)
    return
  }
  b.vy += G * K.g * dt
  if (b.kind === 'mouse' && b.y + K.r >= floorUnder(b.x, b.y - 8, now) - 1 && now > (b.at || 0)) {
    // a toy mouse scurries in bursts along whatever it is on
    b.at = now + rnd(500, 1400)
    b.dir = Math.random() < 0.5 ? -1 : 1
    b.vx = b.dir * rnd(110, 250)
  }
  b.x += b.vx * dt
  b.y += b.vy * dt
  b.rot += (b.vr ?? b.vx / (K.r * 3)) * dt
  if (b.vr) b.vr *= 1 - 1.5 * dt
  const fl = floorUnder(b.x, b.y - 8, now)
  if (b.y + K.r >= fl && b.vy > 0) {
    b.y = fl - K.r
    b.vy = Math.abs(b.vy) > 140 ? -b.vy * K.bounce : 0
    b.vx *= K.keep
  }
  if (b.x < 8 || b.x > V.W - 8) {
    b.vx = -b.vx
    b.x = clamp(b.x, 8, V.W - 8)
  }
}

/** One slice of physics (h seconds): gravity, walking on the ground, landing with a squash, the walls. */
export function catStep(M, h, now) {
  const R = feetOf(M)
  M.vy += G * h
  if (cat.walk !== null && cat.ground) M.vx += (cat.walk - M.vx) * Math.min(1, h * 9)
  else if (cat.ground)
    M.vx *= Math.max(0, 1 - h * 9) // friction
  else M.vx *= Math.max(0, 1 - h * 0.4)
  M.x += M.vx * h
  M.y += M.vy * h
  const fl = floorUnder(M.x, M.y + R - M.vy * h - 3, now)
  if (M.vy >= 0 && M.y + R >= fl) {
    const hit = M.vy
    M.y = fl - R
    if (hit > 240) M.jvy -= hit * 0.0008 // lands with a squash
    M.vy = hit > 220 ? -hit * 0.3 : 0
    cat.ground = M.vy === 0 || Math.abs(M.vy) < 40
    if (cat.ground) M.vy = 0
  } else if (M.y + R < fl - 3) cat.ground = false
  const lo = 16,
    hi = V.W - 16
  if (M.x < lo) {
    M.x = lo
    M.vx = Math.abs(M.vx) * 0.5
  }
  if (M.x > hi) {
    M.x = hi
    M.vx = -Math.abs(M.vx) * 0.5
  }
}
