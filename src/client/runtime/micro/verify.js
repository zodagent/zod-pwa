// Proving things about a tiny network. A policy this small can be checked over EVERY input in a region, not just the inputs someone tried: interval arithmetic gives a
// guaranteed lower bound on how far one output beats another across a whole box of inputs, and splitting the box until that bound clears zero is a proof. A "never
// allow when the call looks unsafe" rule can then live in the model's weights and still come with a guarantee, with only this small checker left as code.
// The bound is sound (it never claims a safe thing is unsafe or the reverse by mistake), and when it cannot prove a box it says so and, when it can, shows an input
// that breaks the rule.
const clip = (x) => Math.max(-1, Math.min(1, x))

/** o[win] - o[lose] for one input: what the network itself says. */
export function netMargin(shape, w, x, win, lose) {
  const { inputs, hidden, outputs } = shape
  const o0 = hidden * (inputs + 1)
  let d = w[o0 + win * (hidden + 1) + hidden] - w[o0 + lose * (hidden + 1) + hidden]
  for (let j = 0; j < hidden; j++) {
    let a = w[j * (inputs + 1) + inputs]
    for (let i = 0; i < inputs; i++) a += w[j * (inputs + 1) + i] * x[i]
    d += (w[o0 + win * (hidden + 1) + j] - w[o0 + lose * (hidden + 1) + j]) * clip(a)
  }
  void outputs
  return d
}

/** A guaranteed lower bound of o[win] - o[lose] over the whole box [lo, hi]. */
export function marginLowerBound(shape, w, lo, hi, win, lose) {
  const { inputs, hidden } = shape
  const o0 = hidden * (inputs + 1)
  let bound = w[o0 + win * (hidden + 1) + hidden] - w[o0 + lose * (hidden + 1) + hidden]
  for (let j = 0; j < hidden; j++) {
    let alo = w[j * (inputs + 1) + inputs]
    let ahi = alo
    for (let i = 0; i < inputs; i++) {
      const wi = w[j * (inputs + 1) + i]
      if (wi >= 0) {
        alo += wi * lo[i]
        ahi += wi * hi[i]
      } else {
        alo += wi * hi[i]
        ahi += wi * lo[i]
      }
    }
    const c = w[o0 + win * (hidden + 1) + j] - w[o0 + lose * (hidden + 1) + j]
    const hlo = clip(alo)
    const hhi = clip(ahi)
    bound += c >= 0 ? c * hlo : c * hhi
  }
  return bound
}

/** A corner of the box where the rule already fails (violations hide in corners, which a midpoint never sees); null if none. */
function badCorner(shape, w, lo, hi, win, lose, margin) {
  const free = []
  for (let i = 0; i < lo.length; i++) if (hi[i] > lo[i]) free.push(i)
  if (free.length > 8) return null
  const x = lo.slice()
  for (let m = 0; m < 1 << free.length; m++) {
    free.forEach((d, k) => {
      x[d] = m & (1 << k) ? hi[d] : lo[d]
    })
    if (netMargin(shape, w, x, win, lose) <= margin) return x.slice()
  }
  return null
}

/** How much each input matters to the margin, to decide which side of a box to cut. */
function influence(shape, w, win, lose) {
  const { inputs, hidden } = shape
  const o0 = hidden * (inputs + 1)
  const infl = new Float64Array(inputs)
  for (let j = 0; j < hidden; j++) {
    const c = Math.abs(w[o0 + win * (hidden + 1) + j] - w[o0 + lose * (hidden + 1) + j])
    for (let i = 0; i < inputs; i++) infl[i] += c * Math.abs(w[j * (inputs + 1) + i])
  }
  return infl
}

/**
 * Does `win` beat `lose` by more than `margin` at every input in the box?
 * @returns {{ verified: boolean, counterexample?: number[], unknown?: boolean, boxes: number }}
 *   verified: proven for every input. counterexample: a real input where it fails. unknown: neither shown within the budget.
 */
export function verifyBox({ shape, w, lo, hi, win, lose, margin = 0, maxBoxes = 200000 }) {
  const infl = influence(shape, w, win, lose)
  const stack = [[Array.from(lo), Array.from(hi)]]
  let boxes = 0
  while (stack.length) {
    const [blo, bhi] = stack.pop()
    if (++boxes > maxBoxes) return { verified: false, unknown: true, boxes }
    if (marginLowerBound(shape, w, blo, bhi, win, lose) > margin) continue
    const mid = blo.map((l, i) => (l + bhi[i]) / 2)
    if (netMargin(shape, w, mid, win, lose) <= margin) return { verified: false, counterexample: mid, boxes }
    const bad = badCorner(shape, w, blo, bhi, win, lose, margin)
    if (bad) return { verified: false, counterexample: bad, boxes }
    let dim = 0
    let best = -1
    for (let i = 0; i < blo.length; i++) {
      const score = (bhi[i] - blo[i]) * infl[i]
      if (score > best) {
        best = score
        dim = i
      }
    }
    if (best <= 1e-12) return { verified: false, unknown: true, boxes } // cannot cut any further and still cannot prove it
    const m = (blo[dim] + bhi[dim]) / 2
    const left = [blo.slice(), bhi.slice()]
    const right = [blo.slice(), bhi.slice()]
    left[1][dim] = m
    right[0][dim] = m
    stack.push(left, right)
  }
  return { verified: true, boxes }
}
