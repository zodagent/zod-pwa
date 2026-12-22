// Config on the zod object: the settings that give the agent new powers, widen what runs without asking, or send its work somewhere else are
// the person's alone (shared/person-only.js). Ordinary settings (the look of the app) stay as free as before.
import { describe, expect, test } from 'bun:test'
import { keyOf, runScript } from '../../src/server/capability/script.js'
import { createRegistry, defineCapability } from '../../src/shared/capability/kernel.js'
import { PERSON_ONLY_SETTINGS, personOnly } from '../../src/shared/person-only.js'

describe('which settings only the person changes', () => {
  test('powers, permissions and destinations, by the setting named in the call; the look of the app is free', () => {
    for (const id of ['browserControl', 'yolo', 'permSafe', 'permAsk', 'permDangerous', 'llmBaseUrl', 'searxngUrl'])
      expect(personOnly('app_set_setting', { id })).toBe(true)
    for (const id of ['darkMode', 'wallpaper', 'uiFontSize', 'llmModel', 'reduceMotion'])
      expect(personOnly('app_set_setting', { id })).toBe(false)
    expect(personOnly('app.set_setting', { id: 'yolo' })).toBe(true) // by capability id too
    expect(personOnly('app_set_setting')).toBe(false) // no setting named, nothing decided yet
    expect(personOnly('soul_save')).toBe(true) // and the soul, as before
    expect(personOnly('connector_add_server')).toBe(true) // connecting a server may start a program on this computer
    expect(personOnly('connector.add_server')).toBe(true)
    expect(personOnly('connector_enable')).toBe(false)
    // naming one of them through the generic caller is the same call
    expect(personOnly('capability_do', { id: 'soul.save', args: { name: 'x' } })).toBe(true)
    expect(personOnly('capability_do', { id: 'app_set_setting', args: { id: 'yolo', value: 'on' } })).toBe(true)
    expect(personOnly('capability_do', { id: 'app.set_setting', args: { id: 'darkMode', value: 'on' } })).toBe(false)
    expect(personOnly('capability_do', { id: 'memory.save', args: { text: 'x' } })).toBe(false)
    expect(personOnly('capability_do')).toBe(false)
    expect(PERSON_ONLY_SETTINGS.has('darkMode')).toBe(false)
  })
})

describe('a program or a grant cannot flip them', () => {
  const world = () => {
    const reg = createRegistry()
    const set = []
    reg.add(
      defineCapability({
        id: 'app.set_setting',
        summary: 'Change a setting.',
        input: { id: 'string', value: 'string' },
        risk: 'write',
        confirm: (a) => `Change ${a.id}`,
        run: (a) => {
          set.push(a.id)
          return { set: a.id }
        },
      }),
    )
    return { reg, set }
  }

  test('a script that turns the terminal on is refused in the plan and in the run, even with the change on its approved list', async () => {
    const { reg, set } = world()
    const code = 'return zod.app.set_setting({ id: "browserControl", value: "on" })'
    const plan = await runScript({ code, reg, mode: 'plan' })
    expect(plan.ok).toBe(false)
    expect(plan.error).toContain('only by the person')
    const real = await runScript({
      code,
      reg,
      mode: 'real',
      approved: new Set([keyOf('app.set_setting', { id: 'browserControl', value: 'on' })]),
      alsoAllow: () => true,
    })
    expect(real.ok).toBe(false)
    expect(set).toEqual([])
  })

  test('a program may do it only when the person answers on the spot: a yes does it, a no does not, and the approved list never counts', async () => {
    const code = 'return zod.app.set_setting({ id: "browserControl", value: "on" })'
    const listed = new Set([keyOf('app.set_setting', { id: 'browserControl', value: 'on' })])
    const no = world()
    const asked = []
    const refuse = await runScript({
      code,
      reg: no.reg,
      mode: 'real',
      approved: listed,
      ask: async (q) => {
        asked.push(q.text)
        return false
      },
    })
    expect(refuse.ok).toBe(false)
    expect(asked).toEqual(['Not in the plan you approved: Change browserControl']) // asked although the list had it
    expect(no.set).toEqual([])
    const yes = world()
    const done = await runScript({ code, reg: yes.reg, mode: 'real', approved: new Set(), ask: async () => true })
    expect(done.ok).toBe(true)
    expect(yes.set).toEqual(['browserControl'])
  })

  test('the same script for an ordinary setting is planned and runs as before', async () => {
    const { reg, set } = world()
    const code = 'return zod.app.set_setting({ id: "darkMode", value: "on" })'
    const plan = await runScript({ code, reg, mode: 'plan' })
    expect(plan.ok).toBe(true)
    expect(plan.effects.map((e) => e.id)).toEqual(['app.set_setting'])
    const real = await runScript({
      code,
      reg,
      mode: 'real',
      approved: new Set([keyOf('app.set_setting', { id: 'darkMode', value: 'on' })]),
    })
    expect(real.ok).toBe(true)
    expect(set).toEqual(['darkMode'])
  })
})
