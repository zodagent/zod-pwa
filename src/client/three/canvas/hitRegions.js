import { ICONS } from '../icons.js'
import { occAdd, plane } from './drawPrimitives.js'
import { SH, SHL, TI } from './renderCore.js'
import { V } from './shared.js'

export const I = {
  plus: (g) => {
    g.moveTo(10, 4)
    g.lineTo(10, 16)
    g.moveTo(4, 10)
    g.lineTo(16, 10)
  },
  search: (g) => {
    g.arc(9, 9, 5.5, 0, 7)
    g.moveTo(13, 13)
    g.lineTo(17, 17)
  },
  artifact: (g) => {
    g.roundRect(4, 5, 11, 11, 2)
    g.moveTo(13, 3)
    g.lineTo(17, 3)
    g.lineTo(17, 7)
    g.moveTo(17, 3)
    g.lineTo(11, 9)
  },
  plug: (g) => {
    g.moveTo(7, 3)
    g.lineTo(7, 7)
    g.moveTo(13, 3)
    g.lineTo(13, 7)
    g.roundRect(5, 7, 10, 5, 2)
    g.moveTo(10, 12)
    g.lineTo(10, 15)
    g.arc(8, 15, 2, 0, 1.6)
  },
  dots: (g) => {
    ;[4.5, 10, 15.5].forEach((x) => {
      g.moveTo(x + 1.2, 10)
      g.arc(x, 10, 1.2, 0, 7)
    })
  },
  chevD: (g) => {
    g.moveTo(5, 8)
    g.lineTo(10, 13)
    g.lineTo(15, 8)
  },
  chevR: (g) => {
    g.moveTo(8, 5)
    g.lineTo(13, 10)
    g.lineTo(8, 15)
  },
  home: (g) => {
    g.moveTo(3.5, 9.5)
    g.lineTo(10, 4)
    g.lineTo(16.5, 9.5)
    g.moveTo(5.5, 8.5)
    g.lineTo(5.5, 16)
    g.lineTo(14.5, 16)
    g.lineTo(14.5, 8.5)
  },
  panel: (g) => {
    g.roundRect(3, 4, 14, 12, 2.5)
    g.moveTo(12, 4)
    g.lineTo(12, 16)
  },
  chevL: (g) => {
    g.moveTo(12, 5)
    g.lineTo(7, 10)
    g.lineTo(12, 15)
  },
  chevU: (g) => {
    g.moveTo(5, 12)
    g.lineTo(10, 7)
    g.lineTo(15, 12)
  },
  menu: (g) => {
    g.moveTo(3, 6)
    g.lineTo(17, 6)
    g.moveTo(3, 10)
    g.lineTo(11, 10)
    g.moveTo(3, 14)
    g.lineTo(17, 14)
  },
  sidebar: (g) => {
    g.roundRect(3, 4, 14, 12, 2.5)
    g.moveTo(8, 4)
    g.lineTo(8, 16)
  },
  back: (g) => {
    g.moveTo(12, 4)
    g.lineTo(6, 10)
    g.lineTo(12, 16)
  },
  fwd: (g) => {
    g.moveTo(8, 4)
    g.lineTo(14, 10)
    g.lineTo(8, 16)
  },
  code: (g) => {
    g.moveTo(7, 6)
    g.lineTo(3, 10)
    g.lineTo(7, 14)
    g.moveTo(13, 6)
    g.lineTo(17, 10)
    g.lineTo(13, 14)
  },
  list: (g) => {
    g.moveTo(8, 5)
    g.lineTo(17, 5)
    g.moveTo(8, 10)
    g.lineTo(17, 10)
    g.moveTo(8, 15)
    g.lineTo(17, 15)
    g.moveTo(4.5, 5)
    g.lineTo(4.6, 5)
    g.moveTo(4.5, 10)
    g.lineTo(4.6, 10)
    g.moveTo(4.5, 15)
    g.lineTo(4.6, 15)
  },
  term: (g) => {
    g.roundRect(2.5, 4, 15, 12, 2.5)
    g.moveTo(6, 8)
    g.lineTo(9, 10.5)
    g.lineTo(6, 13)
    g.moveTo(11, 13)
    g.lineTo(14, 13)
  },
  diff: (g) => {
    g.roundRect(3.5, 3.5, 13, 13, 2.5)
    g.moveTo(10, 7)
    g.lineTo(10, 13)
    g.moveTo(7, 10)
    g.lineTo(13, 10)
  },
  globe: (g) => {
    g.arc(10, 10, 7, 0, 7)
    g.moveTo(3, 10)
    g.lineTo(17, 10)
    g.moveTo(13.5, 10)
    g.ellipse(10, 10, 3.5, 7, 0, 0, 7)
  },
  folder: (g) => {
    g.moveTo(3, 6)
    g.lineTo(3, 15)
    g.lineTo(17, 15)
    g.lineTo(17, 7.5)
    g.lineTo(9.5, 7.5)
    g.lineTo(8, 5.5)
    g.lineTo(3.5, 5.5)
    g.closePath()
  },
  file: (g) => {
    g.moveTo(5, 3)
    g.lineTo(11.5, 3)
    g.lineTo(15, 6.5)
    g.lineTo(15, 17)
    g.lineTo(5, 17)
    g.closePath()
    g.moveTo(11, 3)
    g.lineTo(11, 7)
    g.lineTo(15, 7)
  },
  min: (g) => {
    g.moveTo(5, 10)
    g.lineTo(15, 10)
  },
  max: (g) => {
    g.roundRect(5, 5, 10, 10, 1.5)
  },
  close: (g) => {
    g.moveTo(5, 5)
    g.lineTo(15, 15)
    g.moveTo(15, 5)
    g.lineTo(5, 15)
  },
  arrow: (g) => {
    g.moveTo(4, 10)
    g.lineTo(16, 10)
    g.moveTo(11, 5)
    g.lineTo(16, 10)
    g.lineTo(11, 15)
  },
  send: (g) => {
    g.moveTo(10, 16)
    g.lineTo(10, 4.5)
    g.moveTo(5, 9.5)
    g.lineTo(10, 4.5)
    g.lineTo(15, 9.5)
  },
  stop: (g) => {
    g.roundRect(5.5, 5.5, 9, 9, 2)
  },
  monitor: (g) => {
    g.roundRect(3, 4, 14, 9.5, 2)
    g.moveTo(7, 16.5)
    g.lineTo(13, 16.5)
    g.moveTo(10, 13.5)
    g.lineTo(10, 16.5)
  },
  // Relays: a dashed route from an open point to a filled one (drawn on 64 units, set here on the icons' 20: bigger ends and fewer dashes, so it reads at 13 px)
  relay: (g) => {
    const way = new Path2D('M7.9 14.7c3.6-1.4 0.9-6.4 5-8.2'),
      end = new Path2D()
    end.arc(15.8, 4.6, 2.1, 0, 7)
    g.setLineDash([1.6, 3.2])
    g.stroke(way)
    g.setLineDash([])
    g.stroke(end)
    g.fill(end)
    g.moveTo(7.2, 15.2)
    g.arc(4.4, 15.2, 2.8, 0, 7)
  },
  branch: (g) => {
    g.moveTo(6, 4)
    g.lineTo(6, 13)
    g.moveTo(16.2, 6)
    g.arc(14, 6, 2.2, 0, 7)
    g.moveTo(8.2, 16)
    g.arc(6, 16, 2.2, 0, 7)
    g.moveTo(14, 8)
    g.quadraticCurveTo(14, 11, 6, 13)
  },
  x: (g) => {
    g.moveTo(6, 6)
    g.lineTo(14, 14)
    g.moveTo(14, 6)
    g.lineTo(6, 14)
  },
  enter: (g) => {
    g.moveTo(15, 5)
    g.lineTo(15, 11)
    g.lineTo(5, 11)
    g.moveTo(8.5, 7.5)
    g.lineTo(5, 11)
    g.lineTo(8.5, 14.5)
  },
  check: (g) => {
    g.moveTo(4, 10.5)
    g.lineTo(8.5, 15)
    g.lineTo(16, 5.5)
  },
  copy: (g) => {
    g.roundRect(7, 7, 9, 9, 2)
    g.moveTo(13, 7)
    g.lineTo(13, 5)
    g.quadraticCurveTo(13, 4, 12, 4)
    g.lineTo(5, 4)
    g.quadraticCurveTo(4, 4, 4, 5)
    g.lineTo(4, 12)
    g.quadraticCurveTo(4, 13, 5, 13)
    g.lineTo(7, 13)
  },
  up: (g) => {
    g.moveTo(6, 9)
    g.lineTo(6, 16)
    g.lineTo(4, 16)
    g.lineTo(4, 9)
    g.closePath()
    g.moveTo(6, 9)
    g.lineTo(9, 3.5)
    g.quadraticCurveTo(11.5, 3.5, 11, 6.5)
    g.lineTo(10.5, 8.5)
    g.lineTo(15, 8.5)
    g.quadraticCurveTo(16.5, 8.5, 16.2, 10)
    g.lineTo(15, 15)
    g.quadraticCurveTo(14.7, 16, 13.5, 16)
    g.lineTo(6, 16)
  },
  down: (g) => {
    g.moveTo(6, 11)
    g.lineTo(6, 4)
    g.lineTo(4, 4)
    g.lineTo(4, 11)
    g.closePath()
    g.moveTo(6, 11)
    g.lineTo(9, 16.5)
    g.quadraticCurveTo(11.5, 16.5, 11, 13.5)
    g.lineTo(10.5, 11.5)
    g.lineTo(15, 11.5)
    g.quadraticCurveTo(16.5, 11.5, 16.2, 10)
    g.lineTo(15, 5)
    g.quadraticCurveTo(14.7, 4, 13.5, 4)
    g.lineTo(6, 4)
  },
  retry: (g) => {
    g.arc(10, 10, 6, -0.6, 4.7)
    g.moveTo(14.5, 3.5)
    g.lineTo(14.5, 6.5)
    g.lineTo(11.5, 6.5)
  },
  pin: (g) => {
    g.moveTo(7, 3.5)
    g.lineTo(13, 3.5)
    g.moveTo(8, 3.5)
    g.lineTo(8, 9)
    g.lineTo(5.5, 12)
    g.lineTo(14.5, 12)
    g.lineTo(12, 9)
    g.lineTo(12, 3.5)
    g.moveTo(10, 12)
    g.lineTo(10, 17)
  },
  sun: (g) => {
    g.arc(10, 10, 3.5, 0, 7)
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      g.moveTo(10 + Math.cos(a) * 6, 10 + Math.sin(a) * 6)
      g.lineTo(10 + Math.cos(a) * 8, 10 + Math.sin(a) * 8)
    }
  },
  moon: (g) => {
    g.arc(10, 10, 6.5, 0.9, 5.4)
    g.arc(12.5, 8, 5, 5.0, 1.2, true)
  },
  gear: (g) => {
    g.arc(10, 10, 3, 0, 7)
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      g.moveTo(10 + Math.cos(a) * 5.5, 10 + Math.sin(a) * 5.5)
      g.lineTo(10 + Math.cos(a) * 7.5, 10 + Math.sin(a) * 7.5)
    }
  },
  keyboard: (g) => {
    g.roundRect(2.5, 5, 15, 10, 2)
    ;[
      [5, 8],
      [8, 8],
      [11, 8],
      [14, 8],
      [6, 11.5],
    ].forEach(([x, y]) => {
      g.moveTo(x, y)
      g.lineTo(x + 0.1, y)
    })
    g.moveTo(8.5, 12)
    g.lineTo(13.5, 12)
  },
  sparkle: (g) => {
    g.moveTo(10, 3)
    g.quadraticCurveTo(10.8, 9.2, 17, 10)
    g.quadraticCurveTo(10.8, 10.8, 10, 17)
    g.quadraticCurveTo(9.2, 10.8, 3, 10)
    g.quadraticCurveTo(9.2, 9.2, 10, 3)
  },
  trash: (g) => {
    g.moveTo(4, 6)
    g.lineTo(16, 6)
    g.moveTo(8, 6)
    g.lineTo(8, 4)
    g.lineTo(12, 4)
    g.lineTo(12, 6)
    g.moveTo(5.5, 6)
    g.lineTo(6.5, 16.5)
    g.lineTo(13.5, 16.5)
    g.lineTo(14.5, 6)
  },
  pencil: (g) => {
    g.moveTo(4, 16)
    g.lineTo(4.8, 12.5)
    g.lineTo(13.5, 3.8)
    g.lineTo(16.2, 6.5)
    g.lineTo(7.5, 15.2)
    g.closePath()
  },
  clip: (g) => {
    g.moveTo(13, 6)
    g.lineTo(7, 12)
    g.quadraticCurveTo(5.5, 13.8, 7.2, 15.2)
    g.quadraticCurveTo(8.8, 16.5, 10.5, 15)
    g.lineTo(15.5, 9.5)
    g.quadraticCurveTo(17.2, 7.5, 15.2, 5.2)
    g.quadraticCurveTo(13, 3.2, 11, 5.4)
    g.lineTo(6, 11)
  },
  play: (g) => {
    g.moveTo(7, 4.5)
    g.lineTo(15, 10)
    g.lineTo(7, 15.5)
    g.closePath()
  },
  box: (g) => {
    g.moveTo(10, 3)
    g.lineTo(16.5, 6.5)
    g.lineTo(16.5, 13.5)
    g.lineTo(10, 17)
    g.lineTo(3.5, 13.5)
    g.lineTo(3.5, 6.5)
    g.closePath()
    g.moveTo(3.5, 6.5)
    g.lineTo(10, 10)
    g.lineTo(16.5, 6.5)
    g.moveTo(10, 10)
    g.lineTo(10, 17)
  },
}

const LP = new Map(),
  LUCIDE = (n) => {
    if (!ICONS[n]) return null
    let p = LP.get(n)
    if (!p) {
      p = ICONS[n].split('|').map((d) => new Path2D(d))
      LP.set(n, p)
    }
    return p
  }

export function icon(name, x, y, size = 18, color = '#b9b7b1', lw = 1.5, fill = false) {
  plane(
    `i|${name}|${size}|${color}|${lw}|${fill}`,
    size,
    size,
    (g) => {
      const lp = LUCIDE(name)
      g.strokeStyle = TI(color)
      g.fillStyle = TI(color)
      g.lineCap = 'round'
      g.lineJoin = 'round'
      if (lp) {
        g.scale(size / 24, size / 24)
        g.lineWidth = lw * 1.2
        lp.forEach((q) => {
          g.stroke(q)
          if (fill) g.fill(q)
        })
        return
      }
      g.scale(size / 20, size / 20)
      g.lineWidth = lw
      g.beginPath()
      I[name](g)
      g.stroke()
      if (fill) g.fill()
    },
    x - size / 2,
    y - size / 2,
  )
  occAdd(x - size / 2, y - size / 2, size, size)
}

/* ---------- hit regions ---------- */
export function hit(x, y, w, h, id, fn, o = {}) {
  if (V.dry || V.NOHIT) return
  const _hx = x,
    _hy = y
  x += V.OX
  y += V.OY + V.PGY
  if (!V.NOSHIFT) {
    const v = SH.value
    if (v.w !== 0 && x + 1 > v.x && x < v.y && (v.w >= 0 ? y > v.z && y < SHL.value : y + h < v.z && y > SHL.value))
      y += v.w
  }
  const y0 = Math.max(y, V.clip[0]),
    y1 = Math.min(y + h, V.clip[1])
  if (y1 <= y0) return
  V.regions.push({
    x,
    y: y0,
    w,
    h: y1 - y0,
    id,
    fn,
    lay: V.LAYER || 0,
    cur: o.cur || 'pointer',
    kb: o.kb,
    drag: o.drag,
    ctx: o.ctx,
    dbl: o.dbl,
    rowDrag: o.rowDrag,
    slider: o.slider,
    cbar: o.cbar,
    hs: o.hs,
  })
}

/* =====================================================================
   DATA — everything the UI shows lives here. Edit zod.DATA, call zod.redraw().
   ===================================================================== */
export const DATA = {}

/** A model id as a composer shows it: no "~" router mark, no provider prefix, no "-latest" ("~deepseek/deepseek-flash-latest" -> "deepseek-flash"). */
export const shortModel = (m) =>
  String(m || '')
    .replace(/^~/, '')
    .replace(/^.*\//, '')
    .replace(/-latest$/, '')

DATA.user = { name: 'sheri', plan: 'Pro' }

DATA.nav = [
  ['New', 'plus'],
  ['Search', 'search'],
]

DATA.groups = ['zod-website', 'zodagent']

DATA.convs = [
  { id: 'w1', title: 'Website download page UI/UX', g: 0 },
  { id: 'w2', title: 'Pitch deck slides website', g: 0 },
  { id: 'c0', title: 'Three.js canvas-based Zod UI/UX', g: 1 },
  { id: 'migr', title: 'Zod to Three.js migration strategy', g: 1, kids: 1 },
  { id: 'cron', title: 'Cron-run chat page not showing latest updates', g: 1, indent: 1, parent: 'migr' },
  { id: 'v', title: 'ZOD vision and architecture', g: 1 },
  { id: 'ctx', title: 'Context panel refactor with Zod', g: 1 },
  { id: 'tp', title: 'Three.js project upgrades', g: 1 },
  { id: 'nav', title: 'Message navigator in context panel', g: 1 },
  { id: 'mob', title: 'Mobile UI/UX overhaul', g: 1 },
  { id: 'aut', title: 'Zod agent autonomy audit', g: 1 },
  { id: 'tm', title: 'Teams page redesign', g: 1 },
  { id: 'supa', title: 'Supabase MCP integration', g: 1, kids: 1 },
  { id: 'merge', title: 'Merge chat live and context panels', g: 1, indent: 1, parent: 'supa' },
  { id: 'sdk', title: 'UI SDK improvements', g: 1 },
  { id: 'dd', title: 'Desktop dropdown resize bug', g: 1 },
  { id: 'lib', title: 'Minimal library design patterns', g: 1 },
  { id: 'pub', title: 'Zod public builds repository', g: 1 },
  { id: 'usb', title: 'Portable app installation with USB option', g: 1 },
  { id: 'rou', title: 'Routines unified component redesign', g: 1 },
  { id: 'ess', title: 'Essential assistant message types', g: 1, kids: 1 },
  { id: 'clean', title: 'Clean noise app-wide for clear AI context', g: 1, indent: 1, parent: 'ess' },
  { id: 'vault', title: 'Vault database backup audit', g: 1 },
  { id: 'rel', title: 'Release notes drafting', g: 1 },
]
