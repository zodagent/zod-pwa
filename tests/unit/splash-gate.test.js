import { describe, expect, test } from 'bun:test'
import { adoptable, gateView, shouldGate } from '../../src/client/three/splashGate.js'

const win = (search = '', { hub = true, skipped = false } = {}) => ({
  location: { search },
  __zodBrowserHub: hub ? {} : undefined,
  sessionStorage: { getItem: () => (skipped ? '1' : null) },
})

describe('splash gate', () => {
  test('it waits for the daemon only on a page with the browser hub that was not told otherwise', () => {
    expect(shouldGate(win())).toBe(true)
    expect(shouldGate(win('?gate=off'))).toBe(false)
    expect(shouldGate(win('?x=1&hub=browser'))).toBe(false)
    expect(shouldGate(win('?hub=server'))).toBe(false)
    expect(shouldGate(win('', { hub: false }))).toBe(false)
    expect(shouldGate(win('', { skipped: true }))).toBe(false)
  })

  test('nothing known yet: a quiet checking state, no steps', () => {
    const v = gateView(null)
    expect(v.phase).toBe('checking')
    expect(v.steps).toEqual([])
  })

  test('no daemon: the install line is the current step and carries the command', () => {
    const v = gateView({ running: false }, 'curl x | sh')
    expect(v.phase).toBe('install')
    expect(v.steps.map((s) => s.state)).toEqual(['now'])
    expect(v.steps[0].cmd).toBe('curl x | sh')
  })

  test('a daemon that runs but is not paired: install is done and connecting is the current step', () => {
    const v = gateView({ running: true, paired: false, version: '0.9.13' }, 'x')
    expect(v.phase).toBe('connect')
    expect(v.steps.map((s) => s.state)).toEqual(['done', 'now'])
    expect(v.steps[0].detail).toContain('0.9.13')
    expect(v.steps[0].cmd).toBeUndefined()
  })

  test('running and paired lets the page in', () => {
    expect(gateView({ running: true, paired: true }).phase).toBe('ready')
  })

  test('a pairing another tab made is taken in only while this one is unpaired', () => {
    const secrets = JSON.stringify({ daemon: '{"port":8785,"token":"t"}' })
    expect(adoptable({ running: true, paired: false }, secrets)).toBe(true)
    expect(adoptable({ running: true, paired: true }, secrets)).toBe(false)
    expect(adoptable({ running: false }, secrets)).toBe(false)
    expect(adoptable({ running: true, paired: false }, '{}')).toBe(false)
    expect(adoptable({ running: true, paired: false }, 'not json')).toBe(false)
  })
})
