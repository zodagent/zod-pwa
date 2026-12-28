// The model pack: the one file a runtime (the Zod PWA, the Zod daemon, a lab) downloads to run the blind controller. It is DATA, never code: a shape, a vector of weights, what the
// controller's inputs and outputs mean (a hash of the protocol it was trained on), what is known about it (its status and the gates it passed or failed), and a set of conformance
// vectors (observations with the exact outputs they must give) so that a runtime written in another language can prove its forward pass is the same before it uses the pack.
// Specification and rules: MODEL_PACK.md. Pure functions, no network, no clock: safe in a browser, a worker, bun and (as a spec) Go.
import { forwardRnn } from '../net.js'
import { decodeOrder, netPolicy } from './controller.js'
import {
  ACT_VERSION,
  AGENTS,
  CLASSES,
  featuresOf,
  inputsOf,
  OPS,
  OUTPUTS,
  paramCount,
  SENSE,
  SENSE_VERSION,
  SLOTS,
} from './protocol.js'

export const PACK_FORMAT = 'zod-model-pack/1'
export const MAX_PACK_BYTES = 2_000_000 // a pack larger than this is refused before it is parsed
export const MAX_WEIGHTS = 100_000
export const MAX_HIDDEN = 512
export const MAX_VECTORS = 64
const WEIGHT_LIMIT = 1000 // a weight larger than this is not a trained weight
const TOLERANCE = 1e-9 // conformance: the same IEEE double arithmetic in the same order gives the same numbers; this absorbs a different but equivalent summation only

/** SHA-256 of a string, as 64 hex characters (SubtleCrypto: browsers, workers, bun, node). */
export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** What the inputs and outputs of a controller of this sense mean: the thing a pack is trained against. A change to any of it is a different protocol, and a pack for another protocol is refused. */
export function protocolSpec(sense) {
  return {
    senseVersion: SENSE_VERSION,
    actVersion: ACT_VERSION,
    sense,
    slots: SLOTS,
    agents: AGENTS,
    classes: CLASSES,
    outputs: OUTPUTS,
    ops: OPS.map((o) => [o.name, Boolean(o.target), Boolean(o.agent)]),
    features: featuresOf(sense).map((f) => [f.name, f.lo, f.hi]),
  }
}
export const protocolHash = (sense) => sha256Hex(JSON.stringify(protocolSpec(sense)))

/** The weights as text, six decimals each, joined by commas: the same bytes in any language ("-0.000000" is written "0.000000"). What `integrity.sha256` is the hash of. */
export const canonicalWeights = (w) => Array.from(w, (v) => v.toFixed(6).replace(/^-0\.000000$/, '0.000000')).join(',')
export const weightsSha256 = (w) => sha256Hex(canonicalWeights(w))

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const finite = (x) => typeof x === 'number' && Number.isFinite(x)
const isList = (x, n) => Array.isArray(x) && (n === undefined || x.length === n)

function checkMeta(pack, problems) {
  const bad = (m) => problems.push(m)
  if (pack.format !== PACK_FORMAT) bad(`format is ${JSON.stringify(pack.format)}, expected ${PACK_FORMAT}`)
  if (typeof pack.name !== 'string' || !/^[a-z0-9-]{1,40}$/.test(pack.name)) bad('name is not a short lowercase slug')
  if (typeof pack.version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(pack.version)) bad('version is not x.y.z')
  const st = pack.status
  if (!isObj(st) || !['shadow-only', 'promoted'].includes(st.mode) || typeof st.promoted !== 'boolean')
    bad('status is missing or has no mode and promoted flag')
  else if (st.promoted !== (st.mode === 'promoted')) bad('status.promoted disagrees with status.mode')
}

function checkShape(pack, problems) {
  const bad = (m) => problems.push(m)
  const n = pack.network
  const sense = pack.protocol?.sense
  if (!isObj(n) || !isObj(n.shape) || !Object.hasOwn(SENSE, sense))
    return bad('network or protocol.sense is missing or unknown')
  const { inputs, hidden, outputs, stateless } = n.shape
  if (inputs !== inputsOf(sense)) bad(`shape.inputs ${inputs} is not ${inputsOf(sense)} for sense ${sense}`)
  if (outputs !== OUTPUTS) bad(`shape.outputs ${outputs} is not ${OUTPUTS}`)
  if (!Number.isInteger(hidden) || hidden < 1 || hidden > MAX_HIDDEN) bad('shape.hidden is not an integer in 1..512')
  if (typeof stateless !== 'boolean') bad('shape.stateless is not a boolean')
  if (problems.length) return
  const vector = paramCount(inputs, hidden, false)
  if (!isList(n.weights, vector) || vector > MAX_WEIGHTS)
    bad(`weights is not a list of ${vector} numbers (at most ${MAX_WEIGHTS})`)
  else if (!n.weights.every((w) => finite(w) && Math.abs(w) <= WEIGHT_LIMIT))
    bad('a weight is not a finite number of reasonable size')
  if (n.trainable !== paramCount(inputs, hidden, stateless))
    bad(`trainable is not ${paramCount(inputs, hidden, stateless)}`)
}

function checkVectors(pack, problems) {
  const bad = (m) => problems.push(m)
  const v = pack.conformance
  if (!isList(v) || v.length < 1 || v.length > MAX_VECTORS)
    return bad(`conformance is not a list of 1..${MAX_VECTORS} vectors`)
  const inputs = pack.network?.shape?.inputs
  for (const [i, c] of v.entries()) {
    const ok =
      isObj(c) &&
      isList(c.observation, inputs) &&
      c.observation.every(finite) &&
      isList(c.logits, OUTPUTS) &&
      c.logits.every(finite) &&
      isObj(c.legal) &&
      isList(c.legal.ops, OPS.length) &&
      isList(c.legal.targets, OPS.length) &&
      isList(c.legal.agents, AGENTS) &&
      isObj(c.order) &&
      [c.order.op, c.order.target, c.order.agent].every(Number.isInteger)
    if (!ok) return bad(`conformance vector ${i} is malformed`)
  }
}

/**
 * Everything that can be checked about a pack without running it: structure, sizes, the protocol hash against THIS runtime's protocol, the weights against their hash. A pack that
 * fails any of it is not installed. Returns the list of problems (empty: structurally sound). Never throws.
 */
export async function validatePack(pack) {
  const problems = []
  try {
    if (!isObj(pack)) return ['the pack is not an object']
    checkMeta(pack, problems)
    checkShape(pack, problems)
    if (problems.length === 0) {
      const sense = pack.protocol.sense
      if (pack.protocol.hash !== (await protocolHash(sense)))
        problems.push(
          'this runtime reads different inputs or outputs than the pack was trained on (protocol hash differs)',
        )
      if (pack.integrity?.sha256 !== (await weightsSha256(pack.network.weights)))
        problems.push('the weights do not match their hash')
    }
    checkVectors(pack, problems)
  } catch (e) {
    problems.push(`unexpected: ${e?.message ?? e}`)
  }
  return problems
}

/** The raw scores the network gives for one observation (a fresh hidden state): what a conformance vector holds. */
export function logitsOf(pack, observation) {
  const { shape, weights } = pack.network
  const h = new Float64Array(shape.hidden)
  const out = new Float64Array(shape.outputs)
  forwardRnn(shape, Float64Array.from(weights), Float64Array.from(observation), h, out)
  return out
}

/**
 * Run the conformance vectors: the forward pass must give the pack's own logits (within a tolerance of 1e-9) and the same order. This is what lets another runtime check itself, and
 * what makes a corrupted or tampered-with pack that still has a right-looking hash show up. Returns the problems (empty: conforms).
 */
export function selfTest(pack) {
  const problems = []
  for (const [i, c] of pack.conformance.entries()) {
    const out = logitsOf(pack, c.observation)
    const worst = out.reduce((m, v, k) => Math.max(m, Math.abs(v - c.logits[k])), 0)
    if (!(worst <= TOLERANCE)) problems.push(`vector ${i}: logits differ by ${worst}`)
    const order = decodeOrder(out, c.legal)
    if (order.op !== c.order.op || order.target !== c.order.target || order.agent !== c.order.agent)
      problems.push(`vector ${i}: the order is ${JSON.stringify(order)}, expected ${JSON.stringify(c.order)}`)
  }
  return problems
}

/** A validated pack as a policy: (observation, legal, first) -> order, the same function the lab evaluated. Only for a pack that passed `validatePack` and `selfTest`. */
export const packPolicy = (pack) => netPolicy(Float64Array.from(pack.network.weights), pack.network.shape)
