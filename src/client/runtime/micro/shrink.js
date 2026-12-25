// Shipping size. A trained package carries its evaluation, its names and its weights as 32-bit numbers (about 5 KB). What the app needs is the weights as one
// signed byte each, a single scale, and the vocabulary: about 300 bytes. expand() rebuilds the full manifest from the schema the app already has, so the
// names cannot drift from what training used. Eight bits are enough only if decisions do not change: the build checks that (see agreement()).
import { SCHEMAS } from './session.js'

const b64 = (bytes) => btoa(String.fromCharCode(...bytes))
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** The smallest form of a package: capability, vocabulary, shape, one scale, the weights as int8 in base64. */
export function shrink(m) {
  const { shape, weights } = m.model
  const scale = Math.max(...weights.map(Math.abs), 1e-9) / 127
  const bytes = Int8Array.from(weights, (w) => Math.round(w / scale))
  return {
    c: m.capability,
    k: m.candidates,
    z: m.null_candidate ?? null,
    a: m.abstain_candidate ?? null,
    m: [shape.inputs, shape.hidden, shape.outputs],
    s: scale,
    w: b64(new Uint8Array(bytes.buffer)),
  }
}

/** Back to a full manifest, with the input names taken from the app's own schema. */
export function expand(c) {
  const schema = SCHEMAS[c.c]
  if (!schema || schema.inputs.length !== c.m[0]) throw new Error(`no matching input schema for ${c.c}`)
  const weights = Array.from(new Int8Array(unb64(c.w).buffer), (b) => b * c.s)
  return {
    protocol: 'jev.decision.v1',
    capability: c.c,
    input_schema: schema.id,
    inputs: schema.inputs,
    vocab: `${c.c}.actions.v1`,
    candidates: c.k,
    null_candidate: c.z,
    abstain_candidate: c.a,
    abstain_below: 0,
    calibration: null,
    model: {
      type: 'tiny_mlp',
      activation: 'hardclip',
      shape: { inputs: c.m[0], hidden: c.m[1], outputs: c.m[2] },
      parameters: weights.length,
      weights,
    },
  }
}

/** How often the shrunk package decides what the full one decides, over `inputs`: the build refuses to ship below the bar. */
export function agreement(full, small, inputs, decide) {
  let same = 0
  for (const x of inputs) if (decide(full, x) === decide(small, x)) same++
  return inputs.length ? same / inputs.length : 1
}
