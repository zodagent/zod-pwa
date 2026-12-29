// One braille loader, many effects. A braille cell is 2 dots wide and 4 high, so a row of N cells is a grid of 2N x 4 dots: an effect says which dots are on at a time,
// and the row is drawn as text. Because it works dot by dot (not frame by frame from a list of glyphs), it can do what a fixed spinner cannot: a wave that moves a dot at
// a time across cells, rain with its own speed per column, a scanner with a trail, a helix, a bouncing ball, a heartbeat, a plasma, dithered "fading" (a braille cell
// has no grey, so brightness is faked by which dots are lit), and a progress bar with a shimmer on its edge.
//
// Pure and dependency-free, and written so the build can also copy it into the splash page (index.html), which runs before the app loads: no imports, and the one
// export is `brailleFx`.

export const brailleFx = (() => {
  // the bit of each dot in a cell: column 0 then column 1, rows 0..3 (dots 1 2 3 7 and 4 5 6 8)
  const BIT = [
    [0x01, 0x02, 0x04, 0x40],
    [0x08, 0x10, 0x20, 0x80],
  ]
  const hash = (a, b, c) => {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  const tri = (u) => 1 - Math.abs(2 * (u - Math.floor(u)) - 1) // 0..1..0, period 1
  // order in which the 8 dots of a cell light up as a thing gets brighter (ordered dither)
  const DITHER = [
    [0, 4],
    [2, 6],
    [5, 1],
    [7, 3],
  ]
  // the dots of a cell in the order they are met walking around its edge (for a comet circling a cell)
  const RING = [
    [0, 0],
    [1, 0],
    [1, 1],
    [1, 2],
    [1, 3],
    [0, 3],
    [0, 2],
    [0, 1],
  ]
  const RING_AT = {}
  RING.forEach(([c, r], i) => {
    RING_AT[`${c}${r}`] = i
  })

  /** Each effect answers, for a dot (x across 0..W-1, y down 0..3) at time t (seconds), whether it is lit. `W` is the row's width in dots, `p` an optional 0..1 value. */
  const EFFECTS = {
    // a sine wave that travels along the row
    wave: (x, y, _W, t) => Math.abs(y - (Math.sin(x * 0.55 - t * 7) + 1) * 1.5) < 0.78,
    // drops falling at their own speed in every column, with a short tail
    rain: (x, y, _W, t) => {
      const pos = (t * (3 + hash(x, 1, 0) * 5) + hash(x, 2, 0) * 8) % 7
      const d = pos - y
      return d >= 0 && d < 2.1
    },
    // a beam that bounces from end to end, easing at the turns, with a sparse trail behind it
    scan: (x, y, W, t) => {
      const at = (u) => (W - 1) * (0.5 - 0.5 * Math.cos(u * 3.3))
      return Math.abs(x - at(t)) < 0.8 || (Math.abs(x - at(t - 0.13)) < 1.7 && (x + y) % 2 === 0)
    },
    // bars rising and falling out of step, like an equalizer
    eq: (x, y, _W, t) =>
      y >= 4 - Math.round(1 + 3 * (0.5 + 0.5 * Math.sin(t * (4 + hash(x, 3, 0) * 4) + hash(x, 4, 0) * 6))),
    // a comet with a three-dot tail circling the edge of each cell, the cells a little apart
    orbit: (x, y, _W, t) => {
      const i = RING_AT[`${x % 2}${y}`],
        head = Math.floor(t * 14) + Math.floor(x / 2) * 2,
        d = (((head - i) % 8) + 8) % 8
      return d < 3
    },
    // two strands that cross, like a DNA helix
    helix: (x, y, _W, t) => {
      const s = 1.4 * Math.sin(x * 0.7 - t * 5)
      return Math.abs(y - (1.5 + s)) < 0.58 || Math.abs(y - (1.5 - s)) < 0.58
    },
    // a ball that bounces off the floor and the ends
    bounce: (x, y, W, t) => {
      const bx = tri(t * 0.8) * (W - 1),
        by = 3 - 3 * Math.abs(Math.sin(t * 5.2))
      return Math.round(bx) === x && Math.round(by) === y
    },
    // the row fades in and out: brightness made of which dots are lit (a dither), each column a little behind the one before
    breathe: (x, y, _W, t) => DITHER[y][x % 2] < (0.5 + 0.5 * Math.sin(t * 2.4 - x * 0.28)) * 8 + 0.3,
    // stars that come and go
    sparkle: (x, y, _W, t) => hash(x, y, Math.floor(t * 7)) > 0.8,
    // a snake that winds up and down the columns
    snake: (x, y, W, t) => {
      const total = W * 4,
        idx = x * 4 + (x % 2 ? 3 - y : y),
        head = (t * 20) % total
      return (((head - idx) % total) + total) % total < Math.min(7, total - 1)
    },
    // a heartbeat line scrolling by: flat, then a spike up and down
    ecg: (x, y, _W, t) => {
      const u = (x * 0.5 + t * 7) % 9
      return u >= 4 && u < 5 ? y <= 2 : u >= 5 && u < 6 ? y >= 2 : y === 2
    },
    // slow colour-field blobs, as dots
    plasma: (x, y, _W, t) =>
      Math.sin(x * 0.45 + t * 2.1) + Math.sin(y * 1.1 - t * 1.7) + Math.sin(x * 0.3 + y * 0.5 + t * 1.3) > 0.45,
    // two comets, one running right on one line and one left on the next
    comet: (x, y, W, t) => {
      const a = (t * 11) % (W + 6),
        b = W + 6 - ((t * 9) % (W + 6))
      return (y === 1 && a - x >= 0 && a - x < 5) || (y === 2 && x - b >= 0 && x - b < 5)
    },
    // a torn picture: a line that jumps from row to row, and noise around it
    tear: (x, y, _W, t) => {
      const f = Math.floor(t * 10)
      return y === Math.floor(hash(f, 7, 0) * 4) || hash(x, y, f) > 0.82
    },
    // a radar line turning around the row's first cell and sweeping out through the rest
    sweep: (x, y, W, t) => {
      const a = (t * 2.2) % 2
      return Math.abs((x / Math.max(1, W - 1)) * 2 - a) < 0.28 || Math.abs((y / 3) * 2 - (a - 0.5)) < 0.1
    },
  }
  const NAMES = Object.keys(EFFECTS)

  // ---- the single-cell loaders -------------------------------------------------------------------------------------------------------------------------------------
  // A row effect spread over one cell (2 dots wide) is a poor picture, so inside the app, where a loader is ONE character, each effect below is designed for the 8 dots
  // of a single cell: a frame number f (counted at the effect's own `fps`, 4 to 16 so nothing strobes) says which dots are lit. The splash keeps the row effects.
  // the dots around the edge in the order a comet meets them; the same walk backwards; and the serpentine down column 0 and up column 1
  const RING_IDX = (c, r) => RING_AT[`${c}${r}`]
  const SERP_IDX = (c, r) => (c === 0 ? r : 7 - r)
  const COLMAJOR = (c, r) => c * 4 + r
  // the order dots are dealt in (a fixed shuffle of the 8)
  const DEAL = [5, 0, 6, 2, 7, 3, 1, 4]
  // a worm that grows one dot at a time to fill the cell and then shrinks from the tail: never empty, never more than 8 (period 15)
  const worm = (idx, f) => {
    const k = f % 15
    return k < 8 ? idx <= k : idx > k - 8
  }
  const rise = (f, n) => [0, 1, 2, 3, 2, 1][Math.floor((f % (n * 6)) / n)] // 0 1 2 3 2 1, each held n frames
  const INNER = (r) => r === 1 || r === 2
  const RING_FRAMES = [
    (_c, r) => INNER(r),
    (_c, r) => INNER(r) || r === 0,
    () => true,
    (_c, r) => r === 0 || r === 3,
    (_c, r) => INNER(r) || r === 3,
    (c, r) => (c === 0 ? r === 1 : r === 2),
  ]
  const CELL = {
    // a comet of three dots around the edge
    orbit: { fps: 14, on: (c, r, f) => (((f - RING_IDX(c, r)) % 8) + 8) % 8 < 3 },
    // the same comet the other way round, with a shorter tail
    comet: { fps: 12, on: (c, r, f) => (((RING_IDX(c, r) - f) % 8) + 8) % 8 < 2 },
    // four dots winding down one column and up the other
    snake: { fps: 14, on: (c, r, f) => (((f - SERP_IDX(c, r)) % 8) + 8) % 8 < 4 },
    // a worm that grows round the edge until the cell is full, then eats itself from the tail
    spiral: { fps: 11, on: (c, r, f) => worm(RING_IDX(c, r), f) },
    // dots pour in column by column until the cell is full, then drain in the same order
    fill: { fps: 9, on: (c, r, f) => worm(COLMAJOR(c, r), f) },
    // dots dealt out in a shuffled order, then taken away in the same order
    deal: { fps: 10, on: (c, r, f) => worm(DEAL[COLMAJOR(c, r)], f) },
    // two drops falling at different speeds, each with a one-dot tail
    rain: {
      fps: 12,
      on: (c, r, f) => {
        const y = c === 0 ? f % 6 : (Math.floor(f * 1.5) + 2) % 6
        return r === y || r === y - 1
      },
    },
    // fades in and out: brightness made of which dots are lit (a dither), at least one always
    breathe: { fps: 12, on: (c, r, f) => DITHER[r][c] < (0.5 + 0.5 * Math.sin(f * 0.3 - Math.PI / 2)) * 7 + 1 },
    // stars that twinkle, and one that always stays
    sparkle: { fps: 9, on: (c, r, f) => hash(c, r, f) > 0.72 || c * 4 + r === Math.floor(hash(f, 9, 9) * 8) },
    // a see-saw: one dot goes down as the other goes up; the left one drags a one-dot trail
    seesaw: { fps: 10, on: (c, r, f) => (c === 0 ? r === rise(f, 1) || r === rise(f + 5, 1) : r === 3 - rise(f, 1)) },
    // a ball that bounces off the floor and the ceiling, switching column at each end
    bounce: {
      fps: 14,
      on: (c, r, f) => {
        const y = rise(f, 1)
        return c === Math.floor(f / 6) % 2 && (r === y || r === [1, 0, 1, 2, 3, 2][f % 6]) // the ball and the dot it just left
      },
    },
    // two bars of different heights going up and down
    eq: { fps: 10, on: (c, r, f) => r >= 4 - (1 + Math.floor(3 * tri(f / (c ? 6 : 9) + c * 0.3))) },
    // a pattern that turns over slowly: a checkerboard, a column, the other checkerboard, the other column, two stripes, the other two
    checker: {
      fps: 6,
      on: (c, r, f) => {
        const k = f % 6
        return k === 0
          ? (c + r) % 2 === 0
          : k === 1
            ? c === 0
            : k === 2
              ? (c + r) % 2 === 1
              : k === 3
                ? c === 1
                : k === 4
                  ? r % 2 === 0
                  : r % 2 === 1
      },
    },
    // a line that sweeps down and back up
    scan: { fps: 14, on: (c, r, f) => r === rise(f, 1) || (r === [1, 0, 1, 2, 3, 2][f % 6] && (c + f) % 2 === 0) },
    // a ring that pulses: the inner rows, then the top joins, then all of it, then only the outer rows, then the bottom, then a diagonal
    ring: { fps: 8, on: (c, r, f) => RING_FRAMES[Math.floor(f / 2) % 6](c, r) },
    // two strands a little out of step, a dot of each in each column riding a sine, so they meet and part
    helix: {
      fps: 12,
      on: (c, r, f) =>
        r === Math.round(1.5 + 1.5 * Math.sin(f * 0.5 + c)) ||
        r === Math.round(1.5 + 1.5 * Math.sin(f * 0.5 + c + 2.4)),
    },
    // a wave: one dot per column on a sine, the columns a little apart
    wave: { fps: 14, on: (c, r, f) => r === Math.round(1.5 + 1.5 * Math.sin(f * 0.6 - c * 1.6)) },
    // a heartbeat: flat, then a spike up, down and a small dip
    ecg: {
      fps: 12,
      on: (c, r, f) => {
        const F = [
          [
            [0, 2],
            [1, 2],
          ],
          [
            [0, 2],
            [1, 2],
          ],
          [
            [0, 2],
            [1, 2],
          ],
          [
            [0, 1],
            [1, 2],
          ],
          [
            [0, 0],
            [0, 1],
            [1, 2],
          ],
          [
            [0, 2],
            [1, 1],
            [1, 0],
          ],
          [
            [0, 2],
            [1, 2],
            [1, 3],
          ],
          [
            [0, 3],
            [1, 3],
          ],
          [
            [0, 2],
            [1, 2],
          ],
          [
            [0, 2],
            [1, 2],
          ],
        ]
        return F[f % 10].some((d) => d[0] === c && d[1] === r)
      },
    },
    // a dot drops in each column in turn and lands on the floor
    cascade: {
      fps: 12,
      on: (c, r, f) => {
        const k = f % 10,
          col = k < 5 ? 0 : 1,
          j = Math.min(k % 5, 3)
        return (c === col && r === j) || (c < col && r === 3)
      },
    },
    // a torn picture: a line that jumps from row to row, and a stray dot (for a step that failed)
    tear: { fps: 10, on: (c, r, f) => r === Math.floor(hash(f, 7, 0) * 4) || hash(c, r, f) > 0.85 },
  }
  const CELL_NAMES = Object.keys(CELL)

  /** The cell of 8 dots as a character. `on(c, r)` says whether the dot in column c, row r is lit. */
  const cell = (on) => {
    let m = 0
    for (let c = 0; c < 2; c++) for (let r = 0; r < 4; r++) if (on(c, r)) m |= BIT[c][r]
    return String.fromCharCode(0x2800 + m)
  }

  /** One cell for a single-cell effect at `ms` milliseconds. */
  function renderCell(name, ms) {
    const e = CELL[name] || CELL.orbit,
      f = Math.floor((ms / 1000) * e.fps)
    return cell((c, r) => e.on(c, r, f))
  }

  /** A row of `n` cells for an effect at `ms` milliseconds. One cell (n = 1) uses the effect's single-cell design; a longer row is the row effect. An unknown effect is the orbit. */
  function render(name, ms, n = 1, p = 0) {
    if (n === 1 && (CELL[name] || !EFFECTS[name])) return renderCell(name, ms)
    const f = EFFECTS[name] || EFFECTS.orbit,
      t = ms / 1000,
      W = n * 2
    let s = ''
    for (let i = 0; i < n; i++) s += cell((c, r) => f(i * 2 + c, r, W, t, p))
    return s
  }

  /**
   * A progress bar of `n` cells that is `p` (0..1) full: filled dots behind, a track of low dots ahead, an edge that fills from the bottom up a dot at a time, and a glint
   * (a dim column) that runs through the filled part.
   */
  function bar(p, ms, n = 16) {
    const W = n * 2,
      edge = Math.max(0, Math.min(1, p)) * W,
      t = ms / 1000,
      glint = ((t * 0.9) % 1.5) * edge
    let s = ''
    for (let i = 0; i < n; i++)
      s += cell((c, r) => {
        const x = i * 2 + c
        if (x + 1 <= edge) return Math.abs(x - glint) < 1.2 ? r % 2 === 1 : true
        if (x < edge) return r >= 4 - Math.ceil((edge - x) * 4) // the cell the edge is in fills from the bottom
        return r === 3 // the track
      })
    return s
  }

  return { names: NAMES, cellNames: CELL_NAMES, render, bar, cell }
})()
