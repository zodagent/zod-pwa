import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addChangelog, bullets, bump, commitMessage, syncWithOrigin } from '../../buildScripts/ship.mjs'

describe('ship: versions', () => {
  test('patch, minor, major and an explicit version', () => {
    expect(bump('2.6.1')).toBe('2.6.2')
    expect(bump('2.6.9', 'patch')).toBe('2.6.10')
    expect(bump('2.6.1', 'minor')).toBe('2.7.0')
    expect(bump('2.6.1', 'major')).toBe('3.0.0')
    expect(bump('2.6.1', '2.9.4')).toBe('2.9.4')
    expect(() => bump('2.6.1', 'huge')).toThrow('patch, minor, major')
  })
})

describe('ship: the changelog', () => {
  const md = '# Changelog\n\n## [2.6.1] — 2026-11-25\n\n- older\n'
  test('a new section goes first, one bullet per line or per " | "', () => {
    const out = addChangelog(md, '2.6.2', 'Faster start | Fixes the card', '2026-11-26')
    expect(
      out.startsWith('# Changelog\n\n## [2.6.2] — 2026-11-26\n\n- Faster start\n- Fixes the card\n\n## [2.6.1]'),
    ).toBe(true)
  })
  test('a version that already has a section is left alone, without needing a summary', () => {
    expect(addChangelog(md, '2.6.1', '')).toBe(null)
  })
  test('no section and no summary is refused before anything slow runs', () => {
    expect(() => addChangelog(md, '2.6.2', '')).toThrow('give a summary')
    expect(bullets('')).toEqual([])
  })
})

describe('ship: the commit message', () => {
  const base = {
    version: '2.6.2',
    notes: '- Faster start\n- Fixes the card',
    stat: ' a.js | 2 +-',
    checks: ['Biome', 'unit tests'],
  }
  test('one clear line, then what changed, the files, how it ships and what was checked', () => {
    const m = commitMessage({ ...base, shell: false })
    expect(m.split('\n')[0]).toBe('2.6.2: Faster start')
    for (const h of ['WHAT CHANGED', 'FILES', 'HOW IT SHIPS', 'CHECKED BEFORE COMMITTING']) expect(m).toContain(h)
    expect(m).toContain('Content update only')
    expect(m).toContain('- unit tests')
  })
  test('a full release says so, and an optional trailer ends the message', () => {
    const m = commitMessage({ ...base, shell: true, trailer: 'Co-Authored-By: Someone <a@b.c>' })
    expect(m.split('\n')[0]).toBe('2.6.2: Faster start (full release)')
    expect(m).toContain('bun run release')
    expect(m.endsWith('Co-Authored-By: Someone <a@b.c>')).toBe(true)
  })
})

describe('syncWithOrigin: bring in GitHub main without replaying merge history', () => {
  const sh = (cwd, ...args) => {
    const r = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@t',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@t',
      },
    })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  const setup = () => {
    const root = mkdtempSync(join(tmpdir(), 'zod-ship-'))
    const origin = join(root, 'origin.git')
    mkdirSync(origin)
    sh(origin, 'init', '-q', '--bare', '-b', 'main')
    const w = join(root, 'w')
    sh(root, 'clone', '-q', origin, 'w')
    sh(w, 'checkout', '-q', '-b', 'main')
    writeFileSync(join(w, 'a.txt'), 'one\n')
    sh(w, 'add', '-A')
    sh(w, 'commit', '-qm', 'one')
    sh(w, 'push', '-q', 'origin', 'main')
    return { root, w, git: (args) => sh(w, ...args) }
  }

  test('a history with merges, GitHub already inside it: nothing is replayed', () => {
    const { root, w, git } = setup()
    git(['checkout', '-q', '-b', 'side'])
    writeFileSync(join(w, 'b.txt'), 'side\n')
    git(['add', '-A'])
    git(['commit', '-qm', 'side'])
    git(['checkout', '-q', 'main'])
    writeFileSync(join(w, 'c.txt'), 'main\n')
    git(['add', '-A'])
    git(['commit', '-qm', 'main work'])
    git(['merge', '-q', '--no-ff', '-m', 'merge side', 'side'])
    const head = git(['rev-parse', 'HEAD'])
    expect(syncWithOrigin(git)).toBe('up to date')
    expect(git(['rev-parse', 'HEAD'])).toBe(head)
    git(['push', '-q', 'origin', 'main'])
    rmSync(root, { recursive: true, force: true })
  })

  test('GitHub has a new commit: it is merged in, and a conflict stops with the merge undone', () => {
    const { root, w, git } = setup()
    const other = join(root, 'other')
    sh(root, 'clone', '-q', join(root, 'origin.git'), 'other')
    writeFileSync(join(other, 'a.txt'), 'theirs\n')
    sh(other, 'commit', '-qam', 'theirs')
    sh(other, 'push', '-q', 'origin', 'main')
    writeFileSync(join(w, 'z.txt'), 'mine\n')
    git(['add', '-A'])
    git(['commit', '-qm', 'mine'])
    expect(syncWithOrigin(git)).toBe('merged')
    // a second round that really conflicts
    writeFileSync(join(other, 'a.txt'), 'theirs 2\n')
    sh(other, 'commit', '-qam', 'theirs 2')
    sh(other, 'push', '-q', 'origin', 'main')
    writeFileSync(join(w, 'a.txt'), 'mine 2\n')
    git(['commit', '-qam', 'mine 2'])
    expect(() => syncWithOrigin(git)).toThrow(/conflict/)
    expect(git(['status', '--porcelain'])).toBe('')
    rmSync(root, { recursive: true, force: true })
  })
})
