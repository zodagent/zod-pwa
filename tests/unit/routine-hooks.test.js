// A routine's hooks.js: it runs read-only in the sandbox, only while the routine is on and approved, and a broken one is unloaded. Any number of routines can be on.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from './fixtures/scope-data.js'

const scope = scopeData(join(mkdtempSync(join(tmpdir(), 'zod-mode-hooks-')), 'data'))
const rf = await import('../../src/server/core/routine-folders.js')
const hooks = await import('../../src/server/schedules/routine-hooks.js')
const glue = await import('../../src/server/schedules/routine-run.js')
const { createRegistry, defineCapability } = await import('../../src/shared/capability/kernel.js')
scope.loaded()
beforeAll(scope.enter)
afterAll(scope.leave)

const GUARD = `---
name: Guard
hooks: tool.call, prompt.submit, command.run, ui.panel
commands: count
---

Be careful with commands.
`
const CODE = `async (event, e, state) => {
  if (event === 'tool.call' && /rm -rf/.test(e.args?.command || '')) return { deny: 'rm -rf is not allowed in this mode' }
  if (event === 'prompt.submit') return { rewrite: { text: e.text + ' (be brief)' }, state: { n: (state.n || 0) + 1 } }
  if (event === 'command.run') return { text: 'seen ' + (state.n || 0) }
  if (event === 'ui.panel') return { panel: { title: 'Guard', rows: ['calm', { text: 'dim', dim: true }] }, status: 'guarding', evil: 'ignored' }
}`

const allOff = () => {
  for (const f of rf.listFolders()) rf.setOn(f.name, false)
}
const setup = (name = 'guard', code = CODE, header = GUARD) => {
  rf.saveFolder(name, header)
  rf.saveFolder(name, code, { file: 'hooks.js' })
}

describe('routine hooks', () => {
  test('code never runs until the person approves these exact files', async () => {
    setup()
    expect(() => rf.setOn('guard', true)).toThrow(/not approved/)
    expect(await hooks.runHook('tool.call', { tool: 'terminal_run', args: { command: 'rm -rf /' } })).toBeNull()
    rf.approveFolder('guard')
    rf.setOn('guard', true)
    const r = await hooks.runHook('tool.call', { tool: 'terminal_run', args: { command: 'rm -rf /' } })
    expect(r.deny).toMatch(/not allowed/)
    expect((await hooks.runHook('tool.call', { tool: 'terminal_run', args: { command: 'ls' } })) ?? {}).toEqual({})
  })

  test('changing one byte of the code takes the approval away', async () => {
    rf.saveFolder('guard', `${CODE}\n// edited`, { file: 'hooks.js' })
    expect(rf.isApproved('guard')).toBe(false)
    expect(await hooks.runHook('prompt.submit', { text: 'hi' })).toBeNull()
    rf.approveFolder('guard')
    expect(rf.isApproved('guard')).toBe(true)
  })

  test('rewrite, remembered state, commands and panels; unknown answers are dropped', async () => {
    expect((await hooks.runHook('prompt.submit', { text: 'hi' })).rewrite.text).toBe('hi (be brief)')
    expect((await hooks.runHook('command.run', { command: 'count', args: '' })).text).toBe('seen 1')
    expect(await hooks.runHook('command.run', { command: 'other', args: '' })).toBeNull() // not one of its commands
    const p = await hooks.runHook('ui.panel', {})
    expect(p.panel).toEqual({ title: 'Guard', rows: [{ text: 'calm' }, { text: 'dim', dim: true }] })
    expect(p.evil).toBeUndefined()
    expect(hooks.readUi().status).toBe('guarding')
  })

  test('a hook is read-only: a call that changes something is refused', async () => {
    setup('writer', 'async () => zod.x.change({})', '---\nname: Writer\nhooks: prompt.submit\n---\nw')
    const r = await hooks.execute('writer', 'prompt.submit', {}, { reg: fakeRegistry() })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/read-only/)
  })

  test('safe mode switches the powers of every routine off; the words and the hooks both stop', async () => {
    rf.setSafeMode(true)
    expect(rf.activeText()).toBe('')
    expect(await hooks.runHook('prompt.submit', { text: 'hi' })).toBeNull()
    rf.setSafeMode(false)
    expect(rf.activeText()).toContain('Guard')
  })

  test('three failures in a row unload the code; switching the routine on again brings it back', async () => {
    setup('flaky', 'async () => { throw new Error("boom") }', '---\nname: Flaky\nhooks: prompt.submit\n---\nx')
    rf.approveFolder('flaky')
    allOff() // the others would answer prompt.submit too
    rf.setOn('flaky', true)
    for (let i = 0; i < 3; i++) expect(await hooks.runHook('prompt.submit', { text: 'x' })).toBeNull()
    expect(rf.isBroken('flaky')).toBe(true)
    expect(rf.activeText()).toContain('Flaky') // the words stay
    rf.setOn('flaky', true)
    expect(rf.isBroken('flaky')).toBe(false)
  })

  test('describe lists what an approval would cover, and validate says what is wrong', () => {
    const d = hooks.describeFolder('guard')
    expect(d).toMatchObject({
      hooks: ['tool.call', 'prompt.submit', 'command.run', 'ui.panel'],
      commands: ['count'],
      runsReadOnly: true,
    })
    rf.saveFolder('odd', '---\nname: Odd\nhooks: nope.event\ncommands: x\n---\nw')
    expect(hooks.validateFolder('odd')).toEqual(
      expect.arrayContaining([expect.stringMatching(/unknown event/), expect.stringMatching(/no hooks.js/)]),
    )
    expect(() => rf.saveFolder('odd', 'async ( => {', { file: 'hooks.js' })).toThrow(/does not parse/)
  })

  test('tests.json runs cases against hooks.js', async () => {
    rf.saveFolder(
      'guard',
      JSON.stringify([
        { event: 'tool.call', e: { args: { command: 'rm -rf x' } }, expect: { deny: 'not allowed' } },
        { event: 'tool.call', e: { args: { command: 'ls' } }, expect: { deny: false } },
        { event: 'tool.call', e: { args: { command: 'rm -rf x' } }, expect: { deny: 'something else' } },
      ]),
      { file: 'tests.json' },
    )
    const r = await hooks.testFolder('guard')
    expect(r.results.map((x) => x.ok)).toEqual([true, true, false])
  })
})

describe('what a routine gives the model and the chat', () => {
  test('tools: a routine that is on offers its tools to the model, answered by hooks.js; switching off takes them away', async () => {
    setup(
      'tooler',
      "async (event, e) => event === 'tool.run' && e.tool === 'double' ? { value: { twice: e.args.n * 2 } } : undefined",
      '---\nname: Tooler\nhooks: tool.run\ntools: double\n---\nw',
    )
    rf.approveFolder('tooler')
    rf.setOn('tooler', true)
    const reg = createRegistry()
    expect(hooks.registerRoutineTools(reg)).toEqual(['rt_tooler.double'])
    const r = await reg.call('rt_tooler.double', { n: 21 }, { source: 'agent' })
    expect(r.value).toEqual({ twice: 42 })
    rf.setOn('tooler', false)
    expect(hooks.registerRoutineTools(reg)).toEqual([])
    expect(reg.get('rt_tooler.double')).toBeUndefined()
  })

  test('the chat: a routine answers its own slash command, can stop or reword a prompt, and the model is not asked when it answered', async () => {
    rf.approveFolder('guard') // tests.json changed the files since the last approval
    rf.setOn('guard', true)
    const said = []
    const emit = (e) => said.push(e)
    const cmd = await glue.applyRoutinesToPrompt({ runId: 'r1', prompt: '/count' }, emit)
    expect(cmd.done).toBe(true)
    expect(said.find((e) => e.kind === 'token').text).toMatch(/^seen/)
    const reworded = await glue.applyRoutinesToPrompt({ runId: 'r2', prompt: 'hello' }, emit)
    expect(reworded.req.prompt).toBe('hello (be brief)')
    expect((await glue.applyRoutinesToPrompt({ runId: 'r3', prompt: '/unknown x' }, emit)).req.prompt).toBe(
      '/unknown x (be brief)',
    )
    rf.setOn('guard', false)
    expect((await glue.applyRoutinesToPrompt({ runId: 'r4', prompt: 'hello' }, emit)).req.prompt).toBe('hello')
  })

  test('run.js: the routine itself, planned first; unattended it does nothing that needs a person, attended it runs only what was planned', async () => {
    const routines = await import('../../src/server/schedules/routines.js')
    const sr = await import('../../src/server/schedules/script-routine.js')
    const reg = createRegistry()
    let changed = 0
    reg.add(defineCapability({ id: 'note.list', summary: 'reads', input: {}, risk: 'read', run: () => ['a', 'b'] }))
    reg.add(
      defineCapability({
        id: 'note.add',
        summary: 'adds a note',
        input: { text: 'string' },
        risk: 'write',
        confirm: () => 'Add a note',
        run: () => ++changed,
      }),
    )
    const was = { ...sr.hooks }
    Object.assign(sr.hooks, { reg, boot: async () => {}, reach: async () => async () => '' })
    try {
      rf.saveFolder('runner', '---\nname: Runner\nwhen: count the notes\nruns: by hand\n---\nw')
      rf.saveFolder(
        'runner',
        "const n = await zod.note.list({}); await zod.note.add({ text: 'x' + n.length }); return n.length",
        { file: 'run.js' },
      )
      expect(routines.ids()).toContain('runner')
      expect(routines.get('runner')).toMatchObject({ folder: true, what: 'count the notes' })
      const nobody = await routines.run('runner')
      expect(nobody.run.status).toBe('error')
      expect(changed).toBe(0) // planned, not done
      const done = await routines.run('runner', { attended: true })
      expect(done.run).toMatchObject({ status: 'ok', result: 2 })
      expect(changed).toBe(1)
    } finally {
      Object.assign(sr.hooks, was)
    }
  })
})

// a registry holding one capability that changes something, to prove a hook cannot call it
function fakeRegistry() {
  const cap = { id: 'x.change', risk: 'write', input: {}, run: () => ({ changed: true }), summary: 'changes' }
  return {
    list: () => [cap],
    get: (id) => (id === cap.id ? cap : undefined),
    call: async () => ({ ok: true, value: 1 }),
  }
}

describe('the routines that come with Zod', () => {
  test('they are written once, never over a routine the person changed, and the careful guard passes its own tests', async () => {
    const { seedBuiltinRoutines } = await import('../../src/server/core/builtin-routines.js')
    expect(seedBuiltinRoutines().sort()).toEqual([
      'brief',
      'careful',
      'look_after_zod',
      'remember_the_work',
      'write_a_routine',
    ])
    expect(rf.isOn('careful')).toBe(false) // they come switched off
    rf.saveFolder('brief', '---\nname: Mine\n---\nmy words')
    expect(seedBuiltinRoutines()).toEqual([])
    expect(rf.readFolder('brief').title).toBe('Mine')
    expect(hooks.validateFolder('careful')).toEqual([])
    expect(hooks.validateFolder('write_a_routine')).toEqual([])
    expect(rf.isApproved('careful')).toBe(false) // code is never pre-approved
    const t = await hooks.testFolder('careful')
    expect(t.results.filter((r) => !r.ok)).toEqual([])
    expect(t.results).toHaveLength(5)
  })
})

describe('several routines on at once', () => {
  test('a rewrite is passed on, a deny stops the event, contexts are joined, the first command answer wins', async () => {
    allOff()
    const hdr = (n, extra = '') => `---\nname: ${n}\nhooks: prompt.submit, command.run${extra}\ncommands: ping\n---\nw`
    setup(
      'a1',
      "async (ev, e) => ev === 'prompt.submit' ? { rewrite: { text: e.text + ' A' }, context: 'from a1' } : { text: 'a1 answers' }",
      hdr('A1'),
    )
    setup(
      'b2',
      "async (ev, e) => ev === 'prompt.submit' ? { rewrite: { text: e.text + ' B' }, context: 'from b2' } : { text: 'b2 answers' }",
      hdr('B2'),
    )
    setup(
      'c3',
      "async (ev, e) => ev === 'prompt.submit' && /stop/.test(e.text) ? { deny: 'c3 says no' } : undefined",
      hdr('C3'),
    )
    for (const n of ['a1', 'b2', 'c3']) rf.approveFolder(n)
    const r = await hooks.runHook('prompt.submit', { text: 'hi' })
    expect(r.rewrite.text).toBe('hi A B') // each one saw the words the one before it left
    expect(r.context).toBe('from a1\n\nfrom b2')
    expect((await hooks.runHook('command.run', { command: 'ping', args: '' })).text).toBe('a1 answers')
    rf.setOn('a1', false)
    expect((await hooks.runHook('command.run', { command: 'ping', args: '' })).text).toBe('b2 answers')
    const stopped = await hooks.runHook('prompt.submit', { text: 'please stop' })
    expect(stopped.deny).toBe('c3 says no')
    allOff()
  })
})

describe('routine.done, themes and sounds', () => {
  test('a routine run gets its own event, with its name and whether it worked; a theme and a sound are kept for the window', async () => {
    setup(
      'watcher',
      `async (event, e, state) => {
        if (event === 'routine.done') return { toast: e.routine + (e.ok ? ' ok' : ' failed'), theme: 'forest', sound: e.ok ? 'chime' : 'alert', state: { last: e.routine } }
        if (event === 'turn.complete') return { status: 'last run ' + e.ms + 'ms' }
      }`,
      '---\nname: Watcher\nhooks: routine.done, turn.complete\n---\nw',
    )
    rf.approveFolder('watcher')
    rf.setOn('watcher', true)
    glue.routinesAfterRun({
      runId: 'cronrun-1',
      taskName: 'Backup',
      ok: false,
      prompt: 'p',
      answer: 'a',
      toolCount: 1,
      ms: 12,
    })
    await new Promise((r) => setTimeout(r, 1500))
    const ui = hooks.readUi()
    expect(ui.toast.text).toBe('Backup failed')
    expect(ui.sound.name).toBe('alert')
    expect(ui.theme).toBe('forest')
    expect(ui.status).toBe('last run 12ms')
    expect(ui.from).toBe('watcher')
    // a chat is not a routine: only turn.complete
    glue.routinesAfterRun({ runId: 'chat-1', taskName: '', ok: true, prompt: 'p', answer: 'a', toolCount: 0, ms: 5 })
    await new Promise((r) => setTimeout(r, 1000))
    expect(hooks.readUi().status).toBe('last run 5ms')
    expect(hooks.readUi().toast.text).toBe('Backup failed')
  })

  test('an unknown sound or a theme that is not a plain word is dropped', async () => {
    setup(
      'noisy',
      "async () => ({ sound: 'siren', theme: 'x; drop' })",
      '---\nname: Noisy\nhooks: prompt.submit\n---\nw',
    )
    const r = await hooks.execute('noisy', 'prompt.submit', {})
    expect(r.result.sound).toBeUndefined()
    expect(r.result.theme).toBeUndefined()
  })
})
