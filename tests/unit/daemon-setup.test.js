import { describe, expect, test } from 'bun:test'
import { installCommand, setupSteps } from '../../src/client/three/canvas/daemonSetup.js'

describe('daemon setup steps', () => {
  test('the install line fits the computer: PowerShell on Windows, a shell line elsewhere', () => {
    expect(installCommand('Win32')).toContain('install.ps1 | iex')
    expect(installCommand('Linux x86_64')).toContain('install.sh | sh')
    expect(installCommand('MacIntel')).toContain('install.sh | sh')
  })

  test('with no daemon the first step is the current one and nothing else is done', () => {
    const s = setupSteps({ running: false })
    expect(s.map((x) => x.done)).toEqual([false, false, false, false])
    expect(s.findIndex((x) => x.current)).toBe(0)
  })

  test('each step ticks off by itself and the arrow moves to the next one', () => {
    const up = setupSteps({ running: true, paired: false })
    expect(up[0].done).toBe(true)
    expect(up.findIndex((x) => x.current)).toBe(1)
    const paired = setupSteps({ running: true, paired: true, extension: { connected: false } })
    expect(paired.findIndex((x) => x.current)).toBe(2)
    const all = setupSteps({ running: true, paired: true, extension: { connected: true } })
    expect(all.slice(0, 3).every((x) => x.done)).toBe(true)
    expect(all.some((x) => x.current)).toBe(false) // the MCP-client step is optional: it never blocks "all set"
  })
})
