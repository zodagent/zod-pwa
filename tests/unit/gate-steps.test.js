// The splash shows its checks one at a time: which one comes next.
import { expect, test } from 'bun:test'
import { nextStep } from '../../src/client/three/gateSteps.js'

const step = (id, state = 'done', more = {}) => ({ id, state, ...more })
/** The checks shown, in order, until one stays. */
const order = (steps) => {
  const seen = new Set()
  const ids = []
  for (let s = nextStep(steps, seen); s; s = nextStep(steps, seen)) {
    if (seen.has(s.id)) return ids
    ids.push(s.id)
    if (s.state !== 'done') return ids
    seen.add(s.id)
  }
  return ids
}

test('all in place: each once, the last stays', () => {
  const steps = [step('daemon'), step('login'), step('password'), step('extension')]
  expect(order(steps)).toEqual(['daemon', 'login', 'password', 'extension'])
  expect(nextStep(steps, new Set(['daemon', 'login', 'password', 'extension'])).id).toBe('extension')
})

test('a check that failed or needs the person stops there, and goes on when it is done', () => {
  expect(order([step('daemon'), step('login'), step('password', 'now'), step('extension', 'now')]).at(-1)).toBe(
    'password',
  )
  const seen = new Set(['daemon', 'login'])
  expect(nextStep([step('daemon'), step('login'), step('password'), step('extension', 'now')], seen).id).toBe(
    'password',
  )
})

test('a daemon older than the page is shown last, so its warning stays; no checks, nothing', () => {
  expect(order([step('daemon', 'done', { warn: true }), step('login')])).toEqual(['login', 'daemon'])
  expect(nextStep([], new Set())).toBeNull()
})
