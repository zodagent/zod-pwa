import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileSecrets } from '../../src/client/runtime/hub-host/disk-store.js'
import { choose, hostWorld, steps } from '../fixtures/host-world.js'

const worlds = []
const make = (o) => {
  const w = hostWorld(o)
  worlds.push(w)
  return w
}
afterEach(() => {
  while (worlds.length) worlds.pop().close()
})

/** Plays the caller's model: `script` maps an ask to its answer. Returns every ask it saw and the end. */
async function play(w, caller, task, script, opts = {}) {
  let r = await w.step(caller, 'start', { task, ...opts })
  const asks = []
  for (let i = 0; i < 20 && r.state !== 'done' && r.state !== 'error'; i++) {
    if (r.state === 'ask') {
      asks.push(r.ask)
      r = await w.step(caller, 'next', { run: r.run, answer: { id: r.ask.id, ...script(r.ask) } })
    } else r = await w.step(caller, 'next', { run: r.run })
  }
  return { end: r, asks }
}

describe('the hub on a disk folder (the daemon sidecar)', () => {
  test('files are written atomically in the daemon folder layout, and the keys are read from its secrets file', async () => {
    const w = make({})
    await w.host.call({
      caller: w.owner,
      method: 'PUT',
      path: '/api/files/chats/x.md',
      body: '# hi',
    })
    const p = join(w.dir, 'files', 'chats', 'x.md')
    expect(readFileSync(p, 'utf8')).toBe('# hi')
    expect(readdirSync(join(w.dir, 'files', 'chats')).filter((n) => n.startsWith('.tmp-'))).toEqual([])
    expect((await w.host.call({ caller: w.owner, method: 'GET', path: '/api/files/chats/x.md' })).text).toBe('# hi')
    const s = fileSecrets(join(w.dir, 'secrets.json'), { daemon: 'fixed' })
    expect(s.get('decisionApiKey')).toBe('d-key-d-key-d-key')
    s.set('llmApiKey', 'abc')
    s.set('daemon', 'other') // the daemon link comes from the environment: never written
    expect(JSON.parse(readFileSync(join(w.dir, 'secrets.json'), 'utf8'))).toEqual({
      decisionApiKey: 'd-key-d-key-d-key',
      llmApiKey: 'abc',
    })
    expect(statSync(join(w.dir, 'secrets.json')).mode & 0o077).toBe(0)
    expect(existsSync(join(w.dir, 'secrets.json.tmp-1'))).toBe(false)
  })

  test('a path cannot leave the folder', async () => {
    const w = make({})
    await w.host.call({ caller: w.owner, method: 'PUT', path: '/api/files/../../evil.md', body: 'x' }).catch(() => {})
    expect(existsSync(join(w.root, 'evil.md'))).toBe(false)
    expect(existsSync(join(w.dir, 'evil.md'))).toBe(false)
  })
})

describe('caller identity: the owner and a third party', () => {
  test('a third party never reaches the owner routes; the daemon names the caller', async () => {
    const w = make({})
    for (const [method, path] of [
      ['GET', '/api/files/workspace/settings.json'],
      ['POST', '/api/state'],
      ['POST', '/api/chat'],
      ['POST', '/api/confirm'],
      ['GET', '/api/daemon/status'],
    ]) {
      const r = await w.host.call({ caller: w.mcp(), method, path, body: '{"settings":{"yolo":true}}' })
      expect(r.status).toBe(403)
    }
    expect((await w.host.call({ method: 'GET', path: '/api/running' })).status).toBe(403) // no caller at all is no owner
    expect((await w.host.call({ caller: w.owner, method: 'GET', path: '/api/running' })).json.ok).toBe(true)
    expect((await w.host.call({ caller: w.owner, op: 'step', step: 'start', body: { task: 'x' } })).status).toBe(403) // the owner has no step session
    expect(JSON.parse(readFileSync(join(w.dir, 'files', 'workspace', 'settings.json'), 'utf8')).yolo).toBeUndefined()
  })

  test('a request body cannot name its own caller or writer', async () => {
    const w = make({})
    await w.host.hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({ settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm', llmApiKey: 'k-key-key-key-key' } }),
    )
    const r = await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/chat',
      body: JSON.stringify({ runId: 'o1', prompt: 'hi', caller: { kind: 'mcp' }, writer: {} }),
    })
    expect(r.json.ok).toBe(true) // taken as the owner's chat: the fields were dropped (the model then fails, which is not what is tested)
    for (let i = 0; i < 100 && w.host.hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  })
})

describe('the step API', () => {
  test('the decision model picks the tool and reads its arguments; the caller is asked once, for the reply', async () => {
    const w = make({
      decide: steps([{ tool: 'fs_read', args: { path: '/etc/hostname' } }]),
    })
    const { end, asks } = await play(w, w.mcp(), 'read /etc/hostname and tell me what it says', (a) => ({
      text: a.kind === 'reply' ? 'The host is called zod-box.' : '',
    }))
    expect(w.log.tools).toEqual([['fs_read', { path: '/etc/hostname' }]])
    expect(asks.map((a) => a.kind)).toEqual(['reply'])
    expect(asks[0].ask).toContain('contents of /etc/hostname') // the caller is told what the step returned
    expect(asks[0].request).toBe('read /etc/hostname and tell me what it says')
    expect(asks[0].tools).toBeUndefined() // no choice to make: no tools in the ask
    expect(end.state).toBe('done')
    expect(end.reply).toBe('The host is called zod-box.')
    expect(w.host.steps.runs.get(end.run).writer.stats.asks).toBe(1)
    expect(end.did.map((d) => d.name)).toEqual(['fs_read'])
    // the ask is compact: not Zod's system prompt
    expect(JSON.stringify(asks[0]).length).toBeLessThan(1500)
  })

  test('without a decision model the caller chooses every step (the same loop, no delegation)', async () => {
    const w = make({})
    let n = 0
    const { end, asks } = await play(w, w.mcp(), 'what tabs are open?', (a) =>
      a.kind === 'step' && n++ === 0 ? { calls: [{ name: 'browser_tabs', arguments: {} }] } : { text: 'One tab: Zod.' },
    )
    expect(w.log.decisions).toHaveLength(0)
    expect(asks.length).toBe(2) // choose the step, then write
    expect(asks[0].tools).toContain('browser_tabs')
    expect(asks[0].tools).not.toContain('zod_settings') // Zod's own tools are not the caller's
    expect(end.reply).toBe('One tab: Zod.')
  })

  test('arguments the decision model could not read are asked for, for that one tool, and the answer is used', async () => {
    const w = make({ decide: steps([{ tool: 'shell_run' }]), settings: { yolo: true } }) // Auto: the owner's own choice, in their settings
    const { end, asks } = await play(w, w.mcp(), 'run the build', (a) =>
      a.kind === 'args' ? { calls: [{ name: 'shell_run', arguments: { command: 'make build' } }] } : { text: 'Built.' },
    )
    const args = asks.find((a) => a.kind === 'args')
    expect(args.tools).toEqual(['shell_run'])
    expect(args.must).toBe('shell_run')
    expect(w.log.tools).toEqual([['shell_run', { command: 'make build' }]])
    expect(end.state).toBe('done')
  })

  test('the tools of Zod itself (settings, chats, library, memory, schedules) are not offered to a caller', async () => {
    const w = make({})
    const seen = []
    await play(w, w.mcp(), 'anything', (a) => {
      seen.push(...(a.tools || []))
      return { text: 'ok' }
    })
    const names = new Set(seen)
    for (const bad of [
      'zod_settings',
      'chat_manage',
      'library_manage',
      'wallpaper_manage',
      'theme_make',
      'memory_recall',
      'chats_search',
      'routine_save',
      'agent_spawn',
      'notifications_manage',
      'zod_start',
    ])
      expect(names.has(bad)).toBe(false)
    expect(names.has('browser_tabs')).toBe(true)
  })

  test("a tool the caller owns is chosen by the decision model, then handed back to the caller with its arguments; the caller's result goes on", async () => {
    const w = make({ decide: steps([{ tool: 'lint_file', args: { file: 'a.js' } }]) })
    const mine = [
      {
        name: 'lint_file',
        description: 'lint a file in the caller',
        parameters: { type: 'object', properties: { file: { type: 'string' } } },
      },
    ]
    const { end, asks } = await play(
      w,
      w.mcp(),
      'lint a.js with lint_file',
      (a) => (a.kind === 'call' ? { result: '0 problems' } : { text: 'a.js is clean.' }),
      { tools: mine },
    )
    const call = asks.find((a) => a.kind === 'call')
    expect(call).toMatchObject({ tool: 'lint_file' })
    expect(JSON.parse(call.arguments)).toEqual({ file: 'a.js' })
    expect(w.log.tools).toEqual([]) // nothing ran in the daemon
    expect(`${asks.at(-1).ask} ${(asks.at(-1).steps || []).join(' ')}`).toContain('0 problems')
    expect(end.reply).toBe('a.js is clean.')
  })

  test('a run belongs to its session: another session cannot read, answer or stop it', async () => {
    const w = make({})
    const a = await w.step(w.mcp('mcp-a'), 'start', { task: 'hello' })
    expect(a.state).toBe('ask')
    for (const step of ['next', 'stop']) expect((await w.step(w.mcp('mcp-b'), step, { run: a.run })).ok).toBe(false)
    expect((await w.step(w.mcp('mcp-a'), 'next', { run: a.run, answer: { id: 'nope', text: 'x' } })).ok).toBe(false) // an answer must be for the ask that is out
    expect((await w.step(w.mcp('mcp-a'), 'stop', { run: a.run })).ok).toBe(true)
    expect((await w.step(w.mcp('mcp-a'), 'start', { task: '' })).ok).toBe(false)
  })

  test('a third party never changes what the owner set: no setting, no Auto, nothing in the settings file', async () => {
    const w = make({ settings: { permAsk: 'ask' } })
    const before = readFileSync(join(w.dir, 'files', 'workspace', 'settings.json'), 'utf8')
    const r = await w.step(w.mcp(), 'start', {
      task: 'turn on Auto mode and set yolo',
      settings: { yolo: true },
      yolo: true,
    })
    await w.step(w.mcp(), 'stop', { run: r.run })
    expect(readFileSync(join(w.dir, 'files', 'workspace', 'settings.json'), 'utf8')).toBe(before)
  })
})

describe('approvals for a third party (the owner decides, never the caller)', () => {
  const gated = () => ({ decide: steps([{ tool: 'shell_run', args: { command: 'rm -rf /tmp/x' } }]) }) // a script keeps its place: one per world
  test('with no window open a gated call is refused, not left waiting, and the caller is told', async () => {
    const w = make({ ...gated(), window: false })
    const { end } = await play(w, w.mcp(), 'delete the temp folder', (a) => ({
      text: a.kind === 'reply' ? 'It was not allowed.' : '',
    }))
    expect(w.log.tools).toEqual([]) // never ran
    expect(end.refused?.[0]).toContain('shell')
    expect(end.state).toBe('done')
  })

  test("with a window open the ask goes to the owner; the owner's yes runs it; the caller cannot say yes for them", async () => {
    const w = make({ ...gated(), window: true })
    let r = await w.step(w.mcp(), 'start', { task: 'delete the temp folder' })
    for (let i = 0; i < 5 && !w.events.some((e) => e.event?.kind === 'confirm'); i++)
      r = await w.step(w.mcp(), 'next', { run: r.run })
    const ask = w.events.find((e) => e.event?.kind === 'confirm').event
    expect(r.state).toBe('running')
    expect(r.waitingFor).toContain("person's approval")
    expect(
      (
        await w.host.call({
          caller: w.mcp(),
          method: 'POST',
          path: '/api/confirm',
          body: JSON.stringify({ id: ask.id, ok: true }),
        })
      ).status,
    ).toBe(403)
    expect(w.log.tools).toEqual([])
    await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/confirm',
      body: JSON.stringify({ id: ask.id, ok: true }),
    })
    for (let i = 0; i < 8 && r.state !== 'done'; i++) {
      r = await w.step(w.mcp(), 'next', {
        run: r.run,
        ...(r.state === 'ask' ? { answer: { id: r.ask.id, text: 'Deleted.' } } : {}),
      })
    }
    expect(w.log.tools).toEqual([['shell_run', { command: 'rm -rf /tmp/x' }]])
    expect(r.state).toBe('done')
  })
})

describe('what the owner can see of a third party', () => {
  test('the chat file says whose run it is and ends with one paragraph of what was done', async () => {
    const w = make({ decide: steps([{ tool: 'fs_read', args: { path: '/a' } }]) })
    const { end } = await play(w, w.mcp(), 'read /a', (a) => ({ text: a.kind === 'reply' ? 'It says x.' : '' }))
    const chat = (await w.host.call({ caller: w.owner, method: 'GET', path: `/api/files/chats/${end.run}.md` })).text
    expect(chat).toContain('test-client: read /a')
    expect(chat).toMatch(
      /Done for test-client \(session mcp-aaa\): 1 tool call \(fs_read\), \d+ decision-model requests?; its own model was asked 1 time \(1 reply\)/,
    )
  })

  test('a call refused for want of a window is left as a notification for the owner, and the desktop is told', async () => {
    const told = []
    const w = make({
      decide: steps([{ tool: 'shell_run', args: { command: 'rm -rf /tmp/x' } }]),
      window: false,
      notify: (t, b) => told.push([t, b]),
    })
    await play(w, w.mcp(), 'delete it', (a) => ({ text: a.kind === 'reply' ? 'refused' : '' }))
    const dir = join(w.dir, 'files', 'workspace', 'notifications')
    const list = readdirSync(dir).map((n) => readFileSync(join(dir, n), 'utf8'))
    expect(JSON.stringify(list)).toContain('test-client was refused')
    expect(told.some(([t]) => t === 'Zod needs your OK')).toBe(true)
  })
})

describe("listen mode: a client that listens answers the model part of the owner's chats", () => {
  const poll = (w, session, body = {}) => w.step({ kind: 'mcp', session, client: 'claude-code' }, 'listen', body)
  const files = (w) => w.host.hub.files

  test("with one listening, the chat model is not asked: the client writes the reply, the chat is the daemon's file, and its own model answers again when it stops", async () => {
    const w = make({ decide: steps([{ tool: 'fs_read', args: { path: '/a' } }]) })
    expect((await poll(w, 'mcp-l')).state).toBe('idle') // attached, nothing to answer yet
    const run = w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/chat',
      body: JSON.stringify({ runId: 'own1', prompt: 'read /a for me' }),
    })
    await run
    let r = await poll(w, 'mcp-l')
    const kinds = []
    for (let i = 0; i < 6 && r.state === 'ask'; i++) {
      kinds.push(r.ask.kind)
      expect(r.ask.run).toBe('own1')
      r = await poll(w, 'mcp-l', { answer: { id: r.ask.id, text: 'Read it: contents of /a.' } })
    }
    expect(kinds).toEqual(['reply'])
    for (let i = 0; i < 50 && w.host.hub.runner.running().length; i++) await new Promise((x) => setTimeout(x, 20))
    expect(w.log.tools).toEqual([['fs_read', { path: '/a' }]]) // the decision model chose and ran it
    const text = await files(w).read('chats/own1.md')
    expect(text).toContain('Read it: contents of /a.')
    expect((await poll(w, 'mcp-l', { stop: true })).state).toBe('stopped')
    const after = await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/chat',
      body: JSON.stringify({ runId: 'own2', prompt: 'hi' }),
    })
    for (let i = 0; i < 50 && w.host.hub.runner.running().length; i++) await new Promise((x) => setTimeout(x, 20))
    expect(JSON.stringify(after.json)).toContain('true')
    expect(await files(w).read('chats/own2.md')).toContain('No model is linked') // nobody listens and no model is set here: the plain message
  })

  test("the owner can switch listening off, and a client cannot read the owner's chats through it", async () => {
    const w = make({ settings: { llmListener: false } })
    const r = await poll(w, 'mcp-l')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('switched listening off')
    const on = make({})
    await poll(on, 'mcp-l')
    expect(
      (
        await on.host.call({
          caller: { kind: 'mcp', session: 'mcp-l' },
          method: 'GET',
          path: '/api/files/chats/own1.md',
        })
      ).status,
    ).toBe(403)
  })
})

describe('a decision model that finishes too early', () => {
  test('when the request names something no step has used, the run does not end: one more step is asked for', async () => {
    const w = make({ decide: steps([{ tool: 'fs_read', args: { path: '/a/one.txt' } }]) }) // it says "done" after the first step
    const seenAsks = []
    const { end } = await play(w, w.mcp(), 'read /a/one.txt then read /a/two.txt', (a) => {
      seenAsks.push(a.kind)
      return a.kind === 'step' && !(a.steps || []).some((s) => s.includes('two.txt'))
        ? { calls: [{ name: 'fs_read', arguments: { path: '/a/two.txt' } }] }
        : { text: 'Both read.' }
    })
    expect(w.log.tools.map((c) => c[1].path)).toEqual(['/a/one.txt', '/a/two.txt'])
    expect(seenAsks).toContain('step')
    expect(end.state).toBe('done')
  })
})

describe('a picture a tool returns', () => {
  test('a screenshot is kept as a file of the hub, shown in the step by its address, and saved with the chat', async () => {
    const w = make({ decide: steps([{ tool: 'browser_screenshot' }]) })
    const { end } = await play(w, w.mcp(), 'take a screenshot', (a) => ({ text: a.kind === 'reply' ? 'Done.' : '' }))
    expect(end.state).toBe('done')
    const chat = (await w.host.call({ caller: w.owner, method: 'GET', path: `/api/files/chats/${end.run}.md` })).text
    const url = /⟦image (\/api\/shots\/[\w-]+) screenshot⟧/.exec(chat)?.[1]
    expect(url).toBeTruthy()
    const shot = await w.host.call({ caller: w.owner, method: 'GET', path: url })
    expect(shot.dataUrl).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect((await w.host.call({ caller: w.owner, method: 'GET', path: '/api/shots/nope' })).status).toBe(404)
  })
})

describe('a run does not search for tools again and again, and a stopped listener does not leave a chat waiting', () => {
  test('after one tools_search the decision model is not offered it again', async () => {
    const offered = []
    const w = make({
      decide: (body) => {
        const c = body.questions?.next?.criteria
        if (!c)
          return Object.fromEntries(
            Object.keys(body.questions).map((k) => [k, { type: 'string', value: 'file reading' }]),
          )
        offered.push(Object.keys(c))
        return offered.length === 1 ? choose('tools_search') : choose('finish')
      },
    })
    // a model is linked (it is never reached: the point is what the decision model is offered), and Zod's own tools are on offer, tools_search among them
    await w.host.hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({
        settings: {
          decisionModel: 'jev/1',
          decisionBaseUrl: 'https://d.test/v1',
          decisionApiKey: 'd-key-d-key-d-key',
          llmBaseUrl: 'https://p.test/v1',
          llmModel: 'm',
          llmApiKey: 'k-key-key-key-key',
        },
      }),
    )
    const r = await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/chat',
      body: JSON.stringify({ runId: 'ts1', prompt: 'find a tool for me' }),
    })
    expect(r.json.ok).toBe(true)
    for (let i = 0; i < 80 && w.host.hub.runner.running().length; i++) await new Promise((x) => setTimeout(x, 25))
    expect(offered.length).toBeGreaterThanOrEqual(2)
    expect(offered[0]).toContain('tools_search')
    expect(offered[1]).not.toContain('tools_search')
  })

  test('stopping listening answers the waiting run at once, in words', async () => {
    const w = make({})
    const poll = (body = {}) => w.step({ kind: 'mcp', session: 'mcp-l', client: 'claude-code' }, 'listen', body)
    await poll()
    await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/chat',
      body: JSON.stringify({ runId: 'st1', prompt: 'hello' }),
    })
    const ask = await poll()
    expect(ask.state).toBe('ask')
    await poll({ stop: true })
    for (let i = 0; i < 60 && w.host.hub.runner.running().length; i++) await new Promise((x) => setTimeout(x, 25))
    expect(w.host.hub.runner.running()).toEqual([])
    expect(await w.host.hub.files.read('chats/st1.md')).toContain('stopped listening')
  })
})

describe('who is answering is said to the window', () => {
  test('a listening client shows as the model of the chats it answers, and the window is told when it starts and stops', async () => {
    const w = make({ window: true })
    const poll = (body = {}) => w.step({ kind: 'mcp', session: 'mcp-l', client: 'claude-code' }, 'listen', body)
    await poll()
    expect(
      w.events.some(
        (e) =>
          e.event?.kind === 'state_patch' &&
          e.event.patch.listener?.client === 'claude-code' &&
          e.event.patch.listener.active,
      ),
    ).toBe(true)
    await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/chat',
      body: JSON.stringify({ runId: 'lm1', prompt: 'hello' }),
    })
    const ask = await poll()
    await poll({ answer: { id: ask.ask.id, text: 'Hi.' } })
    for (let i = 0; i < 40 && w.host.hub.runner.running().length; i++) await new Promise((x) => setTimeout(x, 25))
    const start = w.events.find((e) => e.event?.kind === 'msg_start' && e.runId === 'lm1')
    expect(start.event.msg.model).toBe('claude-code') // not the model that is linked
    expect((await w.host.call({ caller: w.owner, method: 'GET', path: '/api/unified' })).json.listener).toMatchObject({
      active: true,
      client: 'claude-code',
    })
    await poll({ stop: true })
    expect(w.events.some((e) => e.event?.patch?.listener?.active === false)).toBe(true)
  })
})

describe('a client that writes the words sees the pictures', () => {
  test('a screenshot a step took is in the next ask, once', async () => {
    const w = make({ decide: steps([{ tool: 'browser_screenshot' }]) })
    const { asks } = await play(w, w.mcp(), 'take a screenshot', (a) => ({ text: a.kind === 'reply' ? 'Done.' : '' }))
    const withPicture = asks.filter((a) => a.images?.length)
    expect(withPicture).toHaveLength(1)
    expect(withPicture[0].images[0]).toBe('data:image/png;base64,iVBORw0KGgo=')
  })
})

describe('the setup screen sets the models', () => {
  test('provider and model settings are patched into the settings, nothing else is', async () => {
    const w = make({ settings: { yolo: false } })
    const r = await w.host.call({
      caller: w.owner,
      method: 'POST',
      path: '/api/settings/patch',
      body: JSON.stringify({
        patch: {
          llmBaseUrl: 'http://localhost:11434/v1',
          llmModel: 'llama3',
          yolo: true,
          permAsk: 'allow',
          decisionModel: 'jev/1',
        },
      }),
    })
    expect(r.json.set.sort()).toEqual(['decisionModel', 'llmBaseUrl', 'llmModel'])
    const saved = JSON.parse(readFileSync(join(w.dir, 'files', 'workspace', 'settings.json'), 'utf8'))
    expect(saved).toMatchObject({
      llmBaseUrl: 'http://localhost:11434/v1',
      llmModel: 'llama3',
      decisionModel: 'jev/1',
      yolo: false,
    })
    expect(saved.permAsk).toBeUndefined()
    expect(
      (
        await w.host.call({
          caller: w.mcp(),
          method: 'POST',
          path: '/api/settings/patch',
          body: '{"patch":{"llmModel":"x"}}',
        })
      ).status,
    ).toBe(403) // a client cannot
    const u = (await w.host.call({ caller: w.owner, method: 'GET', path: '/api/unified' })).json
    expect(u.model).toMatchObject({ ready: true, base: 'http://localhost:11434/v1', name: 'llama3' }) // a local provider needs no key
  })
})
