// Seeded random numbers for the micro-policy lab. Same seed, same numbers, in any browser or in bun: only integer maths and Math.fround, no Math.random.
/** @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    /** @param {number} n */
    int: (n) => Math.floor(next() * n),
    /** @param {number} p */
    chance: (p) => next() < p,
    /** @param {number} mean an exponential wait, built from the same engine-proof log */
    expo: (mean) => -mean * ln(1 - next()),
    /** A normal number (mean 0, spread 1), from the polar method, so it needs no log or cos. */
    gauss() {
      for (;;) {
        const u = next() * 2 - 1
        const v = next() * 2 - 1
        const s = u * u + v * v
        if (s > 0 && s < 1) return u * Math.sqrt((-2 * ln(s)) / s)
      }
    },
  }
}

/** A natural log built from + - * / only (series on the mantissa), because Math.log may differ in the last digit between engines. */
function ln(x) {
  let e = 0
  let m = x
  while (m < 0.5) {
    m *= 2
    e--
  }
  while (m >= 1) {
    m /= 2
    e++
  }
  const y = (m - 1) / (m + 1)
  const y2 = y * y
  let sum = 0
  let term = y
  for (let k = 1; k < 40; k += 2) {
    sum += term / k
    term *= y2
  }
  return 2 * sum + e * Math.LN2
}

/** Split one master seed into independent ones: run i of a study never shares numbers with run j. */
export const subSeed = (master, i) => (Math.imul(master ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(i + 1, 0xc2b2ae35)) >>> 0
