// The background Git backup: it looks only when a repository is linked and something changed, pushes once, and a failure waits and is told once.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'zod-git-auto-'))
const was = { c: process.env.ZOD_CONFIG_DIR, d: process.env.ZOD_DATA_DIR, a: process.env.ZOD_AGENT_DB }
const auto = await import('../../src/server/backup/git-auto.js')
const { readNotifications } = await import('../../src/server/core/notifications.js')
afterAll(() => {
  for (const [k, v] of [
    ['ZOD_CONFIG_DIR', was.c],
    ['ZOD_DATA_DIR', was.d],
    ['ZOD_AGENT_DB', was.a],
  ])
    v === undefined ? delete process.env[k] : (process.env[k] = v)
  rmSync(root, { recursive: true, force: true })
})
const put = (rel, at) => {
  const f = join(root, 'data', rel)
  mkdirSync(join(f, '..'), { recursive: true })
  writeFileSync(f, 'x')
  if (at) utimesSync(f, at / 1000, at / 1000)
}
beforeAll(() => {
  // set while this file's tests run (every file's top level loads first, so a bare assignment above would be the next file's)
  process.env.ZOD_CONFIG_DIR = join(root, 'config')
  process.env.ZOD_DATA_DIR = join(root, 'data')
  process.env.ZOD_AGENT_DB = join(root, 'agent') // the chats are kept in Pi's folder: this test's own, not the other tests'
  put('workspace/chats/a.md', Date.now() - 3600_000)
})

describe('looking for changes', () => {
  test('the newest change under the data folder, without temporary files', () => {
    put('workspace/memory-of-nothing.md', Date.now() - 1000)
    put('workspace/chats/b.md.tmp', Date.now())
    const newest = auto.newestChange(join(root, 'data', 'workspace'))
    expect(newest).toBeLessThan(Date.now() - 500)
    expect(newest).toBeGreaterThan(Date.now() - 5000)
    expect(auto.changedSince(Date.now() - 2000)).toBe(true)
    expect(auto.changedSince(Date.now())).toBe(false)
  })
})

describe('the background push', () => {
  test('nothing is linked: nothing happens', async () => {
    let pushed = 0
    expect(await auto.syncOnce({ linked: () => false, send: async () => pushed++ })).toBe('skipped')
    expect(pushed).toBe(0)
  })

  test('linked and changed: one push, and it is remembered; unchanged since: no push', async () => {
    let pushed = 0
    const send = async () => ++pushed
    expect(await auto.syncOnce({ linked: () => true, send })).toBe('pushed')
    expect(pushed).toBe(1)
    expect(auto.autoStatus()).toMatchObject({ on: true, lastError: '' })
    expect(auto.autoStatus().lastAt).toBeTruthy()
    expect(await auto.syncOnce({ linked: () => true, send })).toBe('skipped') // nothing changed since
    put('workspace/routines/new.md', Date.now() + 2000) // clearly newer than the push, not the same millisecond
    expect(await auto.syncOnce({ linked: () => true, send })).toBe('pushed')
    expect(pushed).toBe(2)
  })

  test('a failure waits before the next try and is told once in the bell', async () => {
    put('workspace/chats/again.md', Date.now() + 5000)
    const send = async () => {
      throw new Error('Git could not sign in. Sign in once with the GitHub CLI (gh auth login).')
    }
    expect(await auto.syncOnce({ linked: () => true, send })).toBe('failed')
    expect(auto.autoStatus().lastError).toMatch(/could not sign in/)
    expect(await auto.syncOnce({ linked: () => true, send })).toBe('skipped') // waiting
    expect(await auto.syncOnce({ linked: () => true, send, force: true })).toBe('failed') // forced: tried, same problem
    expect(readNotifications().filter((n) => /Git backup could not run/.test(n.title))).toHaveLength(1)
  })
})

describe('a backup that cannot work is told once, ends what it began, and cannot hang', () => {
  const stepsFor = () => readNotifications().filter((n) => n.title === 'Backing up to Git…').length

  test('a failure ends its "Backing up…" step with a line of its own, and a quiet retry announces nothing', async () => {
    const ok = async () => ({ warnings: [] })
    put('workspace/chats/fail-a.md', Date.now() + 9000)
    await auto.syncOnce({ linked: () => true, send: ok, force: true }) // a success first: no earlier failure, so the next try announces itself
    const before = stepsFor()
    const send = async () => {
      throw new Error('the remote said no')
    }
    expect(await auto.syncOnce({ linked: () => true, send, force: true })).toBe('failed')
    expect(stepsFor()).toBe(before + 1) // it said it was backing up...
    expect(readNotifications()[0].title).toBe('Git backup could not run') // ...and ended that with a line of its own
    expect(auto.autoStatus().lastError).toBe('the remote said no')
    // the retry after a failure is silent: no new "Backing up…" line that would never be finished
    expect(await auto.syncOnce({ linked: () => true, send, force: true })).toBe('failed')
    expect(stepsFor()).toBe(before + 1)
  })

  test('a push that never ends is stopped, and the next one can start', async () => {
    put('workspace/chats/hang-a.md', Date.now() + 12000)
    const hang = () => new Promise(() => {})
    expect(await auto.syncOnce({ linked: () => true, send: hang, force: true, limitMs: 40 })).toBe('failed')
    expect(auto.autoStatus().lastError).toMatch(/took too long/)
    expect(await auto.syncOnce({ linked: () => true, send: async () => ({ warnings: [] }), force: true })).toBe(
      'pushed',
    )
  })

  test('a start of the app tries again at once, whatever was waiting', async () => {
    put('workspace/chats/wait-a.md', Date.now() + 15000)
    const bad = async () => {
      throw new Error('still no')
    }
    await auto.syncOnce({ linked: () => true, send: bad, force: true })
    expect(await auto.syncOnce({ linked: () => true, send: async () => ({ warnings: [] }) })).toBe('skipped') // waiting
    expect(await auto.syncOnce({ linked: () => true, send: async () => ({ warnings: [] }), retry: true })).toBe(
      'pushed',
    )
  })

  test('files left out because of a key are said once for each list', async () => {
    const left = ['chats/x.md was left out of the backup: a key or password is written in it.']
    const send = async () => ({ warnings: left })
    const count = () => readNotifications().filter((n) => /left out of the Git backup/.test(n.title)).length
    const before = count()
    await auto.syncOnce({ linked: () => true, send, force: true })
    await auto.syncOnce({ linked: () => true, send, force: true })
    expect(count()).toBe(before + 1)
    await auto.syncOnce({ linked: () => true, send: async () => ({ warnings: [] }), force: true }) // fixed: the next different list is said again
    await auto.syncOnce({ linked: () => true, send, force: true })
    expect(count()).toBe(before + 2)
  })
})

describe('two Zod programs on one folder do not both back it up', () => {
  const stateFile = () => join(root, 'config', 'git-backup', 'auto.json')
  const state = () => JSON.parse(readFileSync(stateFile(), 'utf8'))

  test('while another running Zod holds the backup this one leaves it alone, and its own try releases it', async () => {
    put('workspace/chats/lease.md', Date.now() + 20_000)
    const write = (lease) => {
      mkdirSync(join(root, 'config', 'git-backup'), { recursive: true })
      writeFileSync(stateFile(), JSON.stringify({ ...state(), lease }))
    }
    let pushed = 0
    const send = async () => {
      pushed++
      expect(state().lease.pid).toBe(process.pid) // held while it runs
      return { warnings: [] }
    }
    write({ pid: process.ppid, at: Date.now() }) // the program that started this one is a live, different process
    expect(await auto.syncOnce({ linked: () => true, send, force: true })).toBe('skipped')
    expect(pushed).toBe(0)
    write({ pid: process.ppid, at: Date.now() - 20 * 60_000 }) // a lease that was never given back is not held for ever
    expect(await auto.syncOnce({ linked: () => true, send, force: true })).toBe('pushed')
    expect(state().lease).toBeNull()
    write({ pid: 2 ** 22 + 12345, at: Date.now() }) // a program that is gone holds nothing
    expect(await auto.syncOnce({ linked: () => true, send, force: true })).toBe('pushed')
  })
})
