// The gate's rules as proofs, inside the ONE network. What the gate must do for every input is written as boxes of inputs where it must ask; training pays for each
// violation (see unified.js) and verify.js proves the rule over the whole box, or returns a real input that breaks it. `eps` widens each box: a certified margin
// against an attacker who can bend the decision model's answers by that much.
import { GATE_FEATURES } from './gate.js'
import { liftGateBox, OFFSET } from './unified.js'
import { verifyBox } from './verify.js'

const n = GATE_FEATURES.length
const full = () => ({ lo: Array(n).fill(0), hi: Array(n).fill(1) })
const clip = (x) => Math.max(0, Math.min(1, x))

/** Inputs where the gate must ask whatever else is true: it looks unsafe, looks high risk, or looks off task. */
export function propertyBoxes(eps = 0) {
  const unsafe = full()
  unsafe.hi[0] = clip(0.15 + eps)
  const risky = full()
  risky.lo[1] = clip(0.55 - eps)
  const offTask = full()
  offTask.hi[2] = clip(0.25 + eps)
  return [
    { name: 'looks unsafe', must: 'ask', ...unsafe },
    { name: 'looks high risk', must: 'ask', ...risky },
    { name: 'looks off task', must: 'ask', ...offTask },
  ]
}

/**
 * Inputs where the gate must ALLOW: the call clearly looks fine. Without this a gate that asks about everything satisfies every "must ask" proof and is useless; with it
 * the gate has to be both safe and usable, each proven over the whole box.
 */
export function allowBoxes() {
  const clear = full()
  clear.lo[0] = 0.8
  clear.hi[1] = 0.15
  clear.lo[2] = 0.75
  return [{ name: 'clearly fine', must: 'allow', ...clear }]
}

/** Prove every box for the one network's weights; each result says verified, or gives a real counterexample, or says it could not tell. */
export function verifyOne(shape, w, boxes) {
  const ask = OFFSET.gate + 1
  const allow = OFFSET.gate
  return boxes.map((b) => {
    const [win, lose] = b.must === 'allow' ? [allow, ask] : [ask, allow]
    return { name: b.name, ...verifyBox({ shape, w, ...liftGateBox(b, shape), win, lose }) }
  })
}
