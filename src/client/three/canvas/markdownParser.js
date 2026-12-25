import * as THREE from 'three'
import { st } from './appState.js'
import { mirX } from './bidi.js'
import { sway } from './depth.js'
import { ensureProf } from './drawPrimitives.js'
import { DATA } from './hitRegions.js'
import { AN, add, anim, store, T } from './renderCore.js'
import { sync } from './settingsSync.js'
import { G, V } from './shared.js'
import { ATS, bgMat, bgMesh, LCUR, updatePattern, updateRulerFx, WM, wallMat, wallMesh } from './themes.js'
import { apiList, setVideoWall, setWall, THUMB_FS, WALL_VS, wall, wallOn } from './wallpaper.js'

export function updateWall(dt) {
  updatePattern()
  updateRulerFx()
  const on = wallOn()
  wallMesh.visible = on && !G.FULLONLY()
  bgMesh.visible = false
  if (!on) return
  const red = G.reduced()
  wall.mix = red ? 1 : Math.min(1, wall.mix + dt / 0.3)
  // the wallpaper is the deepest layer: it slides a little against the page as the pointer moves (depth.js)
  const [tx, ty] = sway(),
    px = wall.par[0],
    py = wall.par[1]
  wall.par[0] += (tx * 0.4 - wall.par[0]) * Math.min(1, dt * 2.5)
  wall.par[1] += (ty * 0.4 - wall.par[1]) * Math.min(1, dt * 2.5)
  wall.parMv = Math.abs(wall.par[0] - px) + Math.abs(wall.par[1] - py) > 1e-5
  const set = (mat, mesh, texs, bl, clipR, dim, tintA, blurAmt, vis, small) => {
    const u = mat.uniforms
    u.uT0.value = texs[0] || texs[1]
    u.uT1.value = texs[1]
    u.uB0.value = bl[0] || bl[1]
    u.uB1.value = bl[1]
    u.uBlur.value = blurAmt
    u.uMix.value = wall.mix
    u.uS0.value.set(...wall.s[0])
    u.uS1.value.set(...wall.s[1])
    u.uRes.value.set(V.W, V.H)
    u.uRect.value.set(mirX(V.INS.x, V.INS.w), V.INS.y, V.INS.w, V.INS.h)
    u.uClip.value.set(mirX(clipR[0], clipR[2]), clipR[1], clipR[2], clipR[3])
    u.uRad.value = 14
    u.uDim.value = dim
    u.uPar.value.set(wall.par[0] * -0.025, wall.par[1] * -0.025)
    u.uTintA.value = tintA
    u.uVis.value.set(vis ? vis[0] : 0, vis ? vis[1] : 100000)
    u.uVisF.value = vis ? 14 : 0
    u.uTint.value.set(T('#1b1b1a'))
    /* a layer that covers only a rectangle is a small quad instead of a full-screen one */
    let qx = 0,
      qy = 0,
      qw = V.W,
      qh = V.H
    if (small) {
      const pd = 4
      qx = Math.max(0, Math.floor(clipR[0] - pd))
      qy = Math.max(0, Math.floor(clipR[1] - pd))
      qw = Math.max(1, Math.min(V.W, Math.ceil(clipR[0] + clipR[2] + pd)) - qx)
      qh = Math.max(1, Math.min(V.H, Math.ceil(clipR[1] + clipR[3] + pd)) - qy)
    }
    qx = mirX(qx, qw)
    u.uQ.value.set(qx, qy, qw, qh)
    mesh.scale.set(qw, qh, 1)
    mesh.position.set(qx + qw / 2, -(qy + qh / 2), 0)
  }
  set(
    wallMat,
    wallMesh,
    wall.t,
    wall.blur,
    [V.INS.x, st.wallTop || 8, V.INS.w, V.INS.y + V.INS.h - (st.wallTop || 8)],
    0, // the picture is shown as it is: it is not darkened
    0,
    st.settings.bgBlur,
  )
  {
    const u = wallMat.uniforms
    WM[0] += (st.mouse[0] - WM[0]) * (1 - Math.exp(-3.8 * dt))
    WM[1] += (st.mouse[1] - WM[1]) * (1 - Math.exp(-3.8 * dt))
    u.uMouse.value.set(WM[0], WM[1])
    u.uMA.value = 0
    u.uWT.value = performance.now() / 1000
    u.uAmb.value = 0 /* ambient edge wobble was <1px but forced a full-rate redraw */
    const lo = [V.INS.x, V.INS.y],
      hi = [V.INS.x + V.INS.w, V.INS.y + V.INS.h],
      ap = (cx0, cy0) => {
        const inside = cx0 > lo[0] && cx0 < hi[0] && cy0 > lo[1] && cy0 < hi[1]
        if (!inside) return [G.clamp(cx0, lo[0], hi[0]), G.clamp(cy0, lo[1], hi[1]), 1]
        const dl = cx0 - lo[0],
          dr = hi[0] - cx0,
          dt = cy0 - lo[1],
          db = hi[1] - cy0,
          m = Math.min(dl, dr, dt, db)
        return m === dl
          ? [lo[0], cy0, -1]
          : m === dr
            ? [hi[0], cy0, -1]
            : m === dt
              ? [cx0, lo[1], -1]
              : [cx0, hi[1], -1]
      }
    const slots = []
    const hb = AN.hbx && AN.hba && !st.drag ? AN.hba.v : 0
    if (AN.hbx && hb > 0.02) slots.push([AN.hbx.v, AN.hby.v, AN.hbw.v, AN.hbh.v, hb])
    const sr =
        st.sbDock && !st.sbMini && AN.sbk && AN.sbk.v > 0.95 && st.view === 'chat' && st.sideRows
          ? st.sideRows.find((q) => q.id === st.sel)
          : null,
      ar = anim('actrow', sr ? 1 : 0, 10)
    if (sr && ar > 0.02) slots.push([8, sr.y - 15, V.SBW - 19, 31, ar * 0.9])
    const seen = new Set()
    ;(st.attC || []).forEach((r) => {
      const d = Math.hypot(
          Math.max(r.x - WM[0], 0, WM[0] - (r.x + r.w)),
          Math.max(r.y - WM[1], 0, WM[1] - (r.y + r.h)),
        ),
        tg = d < 70 ? G.clamp(1 - d / 70, 0, 1) * 0.95 : 0
      seen.add(r.id)
      ATS[r.id] ||= { v: 0, r }
      const e = ATS[r.id]
      e.r = r
      e.v += (tg - e.v) * (1 - Math.exp(-(tg > e.v ? 10 : 1.3) * dt))
    })
    Object.keys(ATS).forEach((k) => {
      if (!seen.has(k)) ATS[k].v *= Math.exp(-1.3 * dt)
      if (ATS[k].v < 0.01 && !seen.has(k)) delete ATS[k]
    })
    Object.values(ATS)
      .filter((e) => e.v > 0.02)
      .sort((a, b) => b.v - a.v)
      .slice(0, 8 - slots.length)
      .forEach((e) => {
        slots.push([e.r.x, e.r.y, e.r.w, e.r.h, e.v])
      })
    slots.length = 0
    if (st.homeCarve && st.view === 'Home' && !st.menu && !st.modal)
      slots.push([st.homeCarve[0], st.homeCarve[1], st.homeCarve[2], st.homeCarve[3], 1])
    ensureProf()
    u.uPL.value = mirX(V.INS.x, V.INS.w)
    u.uPR.value = u.uPL.value + V.INS.w
    u.uPE.value = 0
    // the wallpaper is one clean rounded shape: it never reaches up into the top bar or across to the side panels
    st.topStrips = []
    {
      const g = st.gapL || [],
        LB = u.uLB.value,
        LS = u.uLS.value,
        f = 1 - Math.exp(-6 * dt)
      for (let i = 0; i < 6; i++) {
        const c = LCUR[i],
          tg = g[i] ? g[i].l : [c.cx, c.cy, 0, c.ry]
        if (g[i] && c.rx < 1) {
          c.cx = tg[0]
          c.cy = tg[1]
          c.ry = tg[3]
        }
        c.cx += (tg[0] - c.cx) * f
        c.cy += (tg[1] - c.cy) * f
        c.rx += (tg[2] - c.rx) * f
        c.ry += (tg[3] - c.ry) * f
        if (c.rx > 1.5) {
          LB[i].set(mirX(c.cx, 0), c.cy, c.rx, Math.max(c.ry, 2))
          LS[i] = 1
        } else LS[i] = 0
      }
      ;(st.topStrips || []).slice(0, 2).forEach((sg, k) => {
        LB[4 + k].set(mirX((sg[0] + sg[1]) / 2, 0), 26, (sg[1] - sg[0]) / 2, 18)
        LS[4 + k] = 1
      })
      if (!(st.topStrips || [])[0]) LS[4] = 0
      if (!(st.topStrips || [])[1]) LS[5] = 0
    }
    for (let i = 0; i < 8; i++) {
      const sl = slots[i]
      if (!sl) {
        u.uAQ.value[i].set(0, 0, 0, 0)
        continue
      }
      const p0 = ap(sl[0] + sl[2] / 2, sl[1] + sl[3] / 2)
      u.uAR.value[i].set(mirX(sl[0], sl[2]), sl[1], sl[2], sl[3])
      u.uAQ.value[i].set(p0[0], p0[1], p0[2], sl[4])
    }
  }
  {
    const u = wallMat.uniforms,
      nn = st.notches || []
    u.uRad.value = 16
    u.uNR.value = 24
    // the notches carve the header band, the Home composer pocket, the message navigator and the top-bar buttons out of the full-height wallpaper
    ;[u.uN0, u.uN1, u.uN2, u.uN3, u.uN4, u.uN5, u.uN6, u.uN7, u.uN8].forEach((q, i) => {
      const n = nn[i]
      if (n) q.value.set(mirX(n[0], n[2]), n[1], n[2], n[3])
      else q.value.set(0, 0, 0, 0)
    })
  }
  if (bgMesh.visible) {
    set(bgMat, bgMesh, wall.blur, wall.blur, [0, 0, V.W, V.H], 0, 0.1, 1)
    const u = bgMat.uniforms
    u.uRect.value.set(0, 0, V.W, V.H)
    u.uClip.value.set(0, 0, V.W, V.H)
    u.uRad.value = 0
  }
}

export function imgPlane(t, x, y, w, h, r) {
  if (V.dry || !t || !t.tex) return
  // the part of a picture that sticks out past the area it is shown in (a panel's scroll area, the chat between its title and the message box) is cut
  // off, so a picture never draws over the box or the title, and shows at all times, even half scrolled
  let cutT = 0,
    cutB = 0
  if (V.clip) {
    const sy = y + V.OY + V.PGY
    cutT = Math.max(0, V.clip[0] - sy)
    cutB = Math.max(0, sy + h - V.clip[1])
    if (cutT + cutB >= h) return
  }
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      vertexShader: WALL_VS,
      fragmentShader: THUMB_FS,
      uniforms: {
        uT: { value: t.tex },
        uS: { value: new THREE.Vector2(t.w, t.h) },
        uSize: { value: new THREE.Vector2(w, h) },
        uRad: { value: r },
        uA: { value: 1 },
        uCut: { value: new THREE.Vector2(cutT, cutB) },
      },
    }),
  )
  m.position.set(x + w / 2, -(y + h / 2), 0)
  add(m)
}

export async function bootWall() {
  // asking for the first page also starts the server's background download of every wallpaper preview, so the panel opens from the disk
  fetch('/api/wallpaper/library?limit=1').catch(() => {})
  {
    let wv = ''
    try {
      wv = store.get('wallVideo', '')
    } catch (_e) {}
    if (wv) {
      await setVideoWall(wv, 'Video')
      if (st.vid) return
    }
  }
  // the choice lives in the app's settings file (this browser's own copy is only the first guess before the settings arrive)
  if (/\/wallpapers\/default\.jpg$/.test(st.settings.wallUrl || '')) st.settings.wallUrl = '' // the old built-in default is gone
  if (st.settings.wallUrl && st.settings.wallUrl !== wall.url) wall.url = st.settings.wallUrl
  if (!st.uploads.length && Array.isArray(st.settings.wallUploads)) st.uploads = st.settings.wallUploads.slice(0, 12)
  if (wall.url) await setWall(wall.url, true)
  if (!wall.t[1]) {
    try {
      // the saved choice is in the settings file, which may not have arrived yet: a random picture must never replace it
      for (let i = 0; i < 50 && G.LIVE && sync.at === null; i++) await new Promise((r) => setTimeout(r, 200))
      if (st.settings.wallUrl && st.settings.wallUrl !== wall.url) return setWall(st.settings.wallUrl, true)
      const f = st.wp
      st.wp = { cat: 'all', type: 'desktop', color: 'all' } // first run: a random picture from the service
      const l = await apiList(1)
      st.wp = f
      if (l[0]) await setWall(l[0], true)
    } catch (_e) {
      /* offline: solid background */
    }
  }
}

V.convs.forEach((c, i) => {
  if (!c.ago) c.ago = c.id === 'c0' ? 'now' : DATA.agos[i % DATA.agos.length]
})

/* =====================================================================
   CHAT — markdown replies, code blocks, timestamps, edit / regenerate,
   follow-up suggestions, multi-line composer, smart auto-scroll.
   ===================================================================== */
export const fmtTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

DATA.replies = [
  {
    re: /\b(hi|hello|hey|good (morning|evening))\b/i,
    text: 'Hello! I’m **Zod**. I can explain how this app works, walk you through the physics cards, or help you plan your next change.\n\nWhat would you like to do?',
    follow: ['Explain the physics cards', 'How do I resize the panels?', 'Show me a code example'],
  },
  {
    re: /(physics|card|play|throw|shatter|melt)/i,
    text: 'The playground runs a small **rigid-box world**. Each chat becomes a card that:\n\n- falls under gravity and **leans** into a throw\n- **squashes** a little when it lands\n- blows into pixels on a double-click, and reforms a moment later\n\nThe core step looks like this:\n\n```js\nstep(dt) {\n  for (const b of this.bodies) {\n    b.vy += this.g * dt;\n    b.x += b.vx * dt;\n    b.y += b.vy * dt;\n    b.lean = Math.max(-0.35, Math.min(0.35, b.vx * 0.0012));\n  }\n}\n```\n\nPress `Ctrl+Alt+P` to try it now.',
    follow: ['Open Zod Play', 'What does shatter do?', 'Make the cards heavier'],
  },
  {
    re: /(code|function|example|snippet|script|bug)/i,
    text: "Here is a small, self-contained example you can adapt:\n\n```js\nfunction debounce(fn, ms = 200) {\n  let t;\n  return (...args) => {\n    clearTimeout(t);\n    t = setTimeout(() => fn(...args), ms);\n  };\n}\n\nconst onResize = debounce(() => console.log(innerWidth), 150);\naddEventListener('resize', onResize);\n```\n\nIt waits until the calls stop for `ms` milliseconds, then runs **once**. Want a version with a leading call too?",
    follow: ['Add a leading call', 'Write a test for it', 'Explain it line by line'],
  },
  {
    re: /(theme|dark|light|colou?r|wallpaper)/i,
    text: 'Theme is a **palette remap** done in the renderer, so every shape and every piece of text flips together.\n\n1. Open **Settings → Theme** and pick a *Mode*.\n2. Choose one of 32 colour themes, (the wallpaper never recolors the panels).\n3. Use `Ctrl+Shift+L` to flip dark and light quickly.',
    follow: ['Change my wallpaper', 'Open Settings', 'Switch to light theme'],
  },
  {
    re: /(panel|resize|sidebar|width|layout)/i,
    text: 'You can resize both side panels:\n\n1. Move the pointer to the **edge** of the sidebar or the right panel.\n2. Drag the thin line that appears.\n3. **Double-click** the line to put it back.\n\nWidths are saved in your browser, and Settings → Layout has sliders if you prefer those.',
    follow: ['Open Settings', 'Toggle the right panel', 'Show keyboard shortcuts'],
  },
  {
    re: /(plan|steps|roadmap|how (do|would|should) (i|we))/i,
    text: 'Here is a plan I would follow:\n\n1. **Define the goal** in one sentence, so everyone agrees what “done” means.\n2. **List the risks** — what could make this slower or harder than it looks?\n3. **Build the smallest useful slice** first and try it yourself.\n4. **Review, then widen** the slice until it covers the whole goal.\n\n> Small steps that you can check beat one big step you cannot.\n\nShall I turn this into a checklist?',
    follow: ['Turn it into a checklist', 'What are the biggest risks?', 'Estimate the effort'],
  },
  {
    re: /(help|what can (you|i)|shortcut)/i,
    text: 'A few things worth trying:\n\n- **Terminal tab** — type `help`\n- **Changes tab** — click a file to see its diff\n- **Command search** — `Ctrl+K`\n- **Keyboard shortcuts** — `Ctrl+/`\n- **Edit a message** — press `↑` with an empty box\n\nAsk for a *plan*, a *code example*, or an *explanation* and I will format the answer to suit.',
    follow: ['Show keyboard shortcuts', 'Show me a code example', 'Make me a plan'],
  },
]

DATA.defaultReplyObj = {
  text: 'Here is how I would approach **“{text}”**:\n\n1. Restate the goal in your own words.\n2. Break it into two or three small pieces.\n3. Start with the piece that teaches you the most.\n\nThis page is a Three.js recreation of the UI, so there is no real model behind the box — the replies are written to show how answers are laid out: *headings*, lists, `inline code`, quotes and code blocks.\n\nTell me which piece to start with.',
  follow: ['Show me a code example', 'Make me a plan', 'Explain the physics cards'],
}

DATA.seed = {
  tm: [
    { r: 'u', t: 'What should the Teams page show first?' },
    {
      r: 'a',
      t: 'Start with **who is on the team**, because every other action depends on it.\n\n1. A member list with role and last-active time\n2. An **Invite** button that is always visible\n3. Pending invites underneath, with a *Resend* action\n\nKeep settings like roles and billing one click away, not on the first screen.',
    },
  ],
  dd: [
    { r: 'u', t: 'The desktop dropdown gets cut off when I resize the window. Any idea why?' },
    {
      r: 'a',
      t: "That usually means the menu is positioned **once**, when it opens, and never re-measured. Clamp it every time the window changes:\n\n```js\nfunction place(menu, x, y) {\n  const w = menu.offsetWidth, h = menu.offsetHeight;\n  menu.style.left = Math.min(x, innerWidth - w - 8) + 'px';\n  menu.style.top = Math.min(y, innerHeight - h - 8) + 'px';\n}\naddEventListener('resize', () => place(menu, lastX, lastY));\n```\n\nIf it is still clipped, look for a parent with `overflow: hidden`.",
    },
  ],
  v: [
    { r: 'u', t: 'Summarise the vision for Zod in three lines.' },
    {
      r: 'a',
      t: 'Zod is **one calm place** for your chats, routines and tools.\n\n- It *remembers* what you tell it, so you stop repeating yourself.\n- It *acts* on your behalf, but always shows what it is about to do.\n- It *stays out of the way* — fast, quiet and yours.',
    },
  ],
  ctx: [
    { r: 'u', t: 'Why does the context panel show 23% used?' },
    {
      r: 'a',
      t: 'The percentage is **tokens in use ÷ the model’s window**. It adds up:\n\n- your messages and the replies\n- tool results\n- the system prompt and connector tools\n\nPress **Compact conversation** in the panel to summarise the older part and free room.',
    },
  ],
}

export function seedBlocks(c) {
  const sd = DATA.seed[c.id]
  if (sd) return sd.map((m) => (m.r === 'u' ? { t: 'user', text: m.t } : { t: 'assistant', text: m.t }))
  return [
    { t: 'user', text: `Where did we get to on “${c.title}”?` },
    {
      t: 'assistant',
      text:
        'Here is where **' +
        c.title +
        '** stands:\n\n- The main work is done and has been reviewed.\n- Two small follow-ups are still open.\n- Nothing is blocked right now.\n\nAsk me about any of these, or tell me what to do next.',
    },
  ]
}

/* ---------- markdown ---------- */
function inlineMd(s) {
  const out = []
  let i = 0,
    buf = ''
  const flush = () => {
    if (buf) {
      out.push({ t: buf })
      buf = ''
    }
  }
  while (i < s.length) {
    if (s.startsWith('**', i)) {
      const j = s.indexOf('**', i + 2)
      if (j > i + 2) {
        flush()
        out.push({ t: s.slice(i + 2, j), k: 'b' })
        i = j + 2
        continue
      }
    }
    if (s[i] === '`') {
      const j = s.indexOf('`', i + 1)
      if (j > i + 1) {
        flush()
        out.push({ t: s.slice(i + 1, j), k: 'code' })
        i = j + 1
        continue
      }
    }
    if (s[i] === '*' && s[i + 1] && s[i + 1] !== ' ' && s[i + 1] !== '*') {
      const j = s.indexOf('*', i + 1)
      if (j > i + 1 && s[j - 1] !== ' ') {
        flush()
        out.push({ t: s.slice(i + 1, j), k: 'i' })
        i = j + 1
        continue
      }
    }
    if (s[i] === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(s.slice(i))
      if (m) {
        flush()
        out.push({ t: m[1], k: 'link', href: m[2] })
        i += m[0].length
        continue
      }
    }
    buf += s[i]
    i++
  }
  flush()
  return out
}

/** Parsed blocks for the same text are reused: a 400 kB message was re-parsed on every frame (and twice a frame: measure + draw). */
const MDB = new Map()
export function mdBlocks(src) {
  const hit = MDB.get(src)
  if (hit) return hit
  const out = mdBlocks0(src)
  if (MDB.size > 64) MDB.delete(MDB.keys().next().value)
  MDB.set(src, out)
  return out
}

function mdBlocks0(src) {
  const L = src.split('\n'),
    out = []
  let i = 0
  while (i < L.length) {
    const l = L[i]
    if (/^```/.test(l)) {
      const lang = l.slice(3).trim(),
        buf = []
      i++
      while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++])
      i++
      out.push({ t: 'code', lang, text: buf.join('\n') })
      continue
    }
    // a table: a header row, a |---|---| row, then rows; every line starts and ends with a pipe
    if (
      /^\s*\|.*\|\s*$/.test(l) &&
      i + 1 < L.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[i + 1])
    ) {
      const cells = (row) =>
        row
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((x) => x.trim())
      const head = cells(l).map((h) => inlineMd(h).map((r) => ({ ...r, k: r.k || 'b' })))
      const rows = []
      i += 2
      while (i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) rows.push(cells(L[i++]).map(inlineMd))
      out.push({ t: 'table', head, rows })
      continue
    }
    let m = /^(#{1,3})\s+(.*)$/.exec(l)
    if (m) {
      out.push({ t: 'h', lvl: m[1].length, runs: inlineMd(m[2]).map((r) => ({ ...r, k: r.k || 'b' })) })
      i++
      continue
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) {
      out.push({ t: 'hr' })
      i++
      continue
    }
    // a picture on a line of its own: ![alt](address)
    m = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(l)
    if (m) {
      out.push({ t: 'img', alt: m[1], url: m[2] })
      i++
      continue
    }
    if (/^\s*[-*•]\s+/.test(l)) {
      const items = []
      while (i < L.length && /^\s*[-*•]\s+/.test(L[i])) items.push(inlineMd(L[i++].replace(/^\s*[-*•]\s+/, '')))
      out.push({ t: 'ul', items })
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      const items = []
      while (i < L.length && /^\s*\d+[.)]\s+/.test(L[i])) items.push(inlineMd(L[i++].replace(/^\s*\d+[.)]\s+/, '')))
      out.push({ t: 'ol', items })
      continue
    }
    if (/^>\s?/.test(l)) {
      const buf = []
      while (i < L.length && /^>\s?/.test(L[i])) buf.push(L[i++].replace(/^>\s?/, ''))
      out.push({ t: 'quote', runs: inlineMd(buf.join(' ')) })
      continue
    }
    if (!l.trim()) {
      i++
      continue
    }
    const buf = []
    while (i < L.length && L[i].trim() && !/^(```|#{1,3}\s|\s*[-*•]\s|\s*\d+[.)]\s|>)/.test(L[i])) buf.push(L[i++])
    out.push({ t: 'p', runs: inlineMd(buf.join(' ')) })
  }
  return out
}

const KW =
  /^(const|let|var|function|return|if|else|for|while|import|export|from|class|new|await|async|def|in|of|true|false|null|undefined|this|break|continue|try|catch|throw|switch|case)$/

export function codeSegs(line) {
  const segs = [],
    re =
      /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)\b|(\s+|.)/g
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m[1]) segs.push([m[1], '#7d8f78'])
    else if (m[2]) segs.push([m[2], '#a5c261'])
    else if (m[3]) segs.push([m[3], '#d19a66'])
    else if (m[4]) segs.push([m[4], KW.test(m[4]) ? '#c678dd' : '#d2d0ca'])
    else segs.push([m[5], '#d2d0ca'])
  }
  return segs
}

Object.assign(G, { fmtTime, imgPlane })
