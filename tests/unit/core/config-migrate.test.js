// Credentials live outside the data folder: the migration, the reading of credentials before and after it, and what an external agent that is
// given the data folder can reach. The access argument is CONDITIONAL on the host confining the agent to the folder (see walkConfined): these tests
// check that condition's consequences, they do not prove that a host confines.
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  destOf,
  finishUnit,
  migrateUnit,
  preflight,
  rollbackUnit,
  unitsOf,
} from '../../../src/server/core/config-migrate.js'
import { configRoot, defaultConfigDir, secretPath } from '../../../src/server/core/data-root.js'
import { appSettings, saveSettings } from '../../../src/server/core/settings.js'
import { approve, isApproved } from '../../../src/server/schedules/routines.js'

const KEY = 'sk-test-0123456789abcdefABCDEF'
const TOKEN = 'tok0123456789abcdef0123456789ab'
const CONN = '{"env":{"API":"conn-secret-value-123"}}'
let base
let env
let cfg
const saved = { d: process.env.ZOD_DATA_DIR, c: process.env.ZOD_CONFIG_DIR }
const put = (p, t) => {
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, t)
}
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

function legacyInstall() {
  put(join(env, 'private', 'llmApiKey.txt'), `${KEY}\n`)
  put(join(env, 'private', 'browserToken.txt'), `${TOKEN}\n`)
  put(join(env, 'private', 'connectors', 'shop.json'), CONN)
  put(join(env, 'private', 'run-authority', '7.json'), '{"runId":"r7"}')
  put(join(env, 'private', 'approvals', 'routines', 'weekly.txt'), 'abc123\n')
  put(join(env, 'private', 'README.md'), '# private\n')
  put(join(env, 'workspace', 'settings.json'), '{"appearance":"dark"}')
  put(join(env, 'workspace', 'chats', 'a.md'), '# a\n')
}
// every regular file an agent could open if its host keeps it inside `root` and follows links only to targets inside `root`
function walkConfined(root) {
  const R = realpathSync(root)
  const out = []
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      let real
      try {
        real = realpathSync(p)
      } catch {
        continue
      }
      if (real !== R && !real.startsWith(`${R}/`)) continue // a link out of the folder is not followed by a confined host
      if (statSync(real).isDirectory()) walk(p)
      else out.push(real)
    }
  }
  walk(R)
  return out
}
const holds = (root, values) =>
  walkConfined(root).filter((f) => {
    const t = readFileSync(f, 'utf8')
    return values.some((v) => t.includes(v))
  })

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'zod-cfg-'))
  env = join(base, 'data')
  cfg = join(base, 'config')
  mkdirSync(env)
  process.env.ZOD_DATA_DIR = env
  process.env.ZOD_CONFIG_DIR = cfg
})
afterEach(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', saved.d],
    ['ZOD_CONFIG_DIR', saved.c],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(base, { recursive: true, force: true })
})

test('the config folder is never the real one in a test, and never inside the data folder by default', () => {
  expect(configRoot()).toBe(cfg)
  process.env.ZOD_CONFIG_DIR = join(defaultConfigDir(), 'secrets')
  expect(() => configRoot()).toThrow(/real Zod config/)
  process.env.ZOD_CONFIG_DIR = defaultConfigDir()
  expect(() => configRoot()).toThrow(/real Zod config/)
})

test('an existing installation: the app keeps working before, after and when the migration is cut off at every step', () => {
  legacyInstall()
  expect(appSettings().llmApiKey).toBe(KEY) // before: the old folder, exactly as it was
  const units = unitsOf(env, cfg)
  expect(preflight(units).ok).toBe(true)
  // find every cut point
  const labels = []
  migrateUnit(units[0], (l) => labels.push(l))
  rmSync(cfg, { recursive: true, force: true })
  expect(labels.length).toBeGreaterThan(8)
  for (let cut = 0; cut < labels.length; cut++) {
    rmSync(cfg, { recursive: true, force: true })
    let n = 0
    expect(() =>
      migrateUnit(units[0], () => {
        if (n++ === cut) throw new Error('cut off')
      }),
    ).toThrow('cut off')
    // nothing is lost at this point: the key is still read, and every original file is still there
    expect(appSettings().llmApiKey).toBe(KEY)
    expect(readFileSync(join(env, 'private', 'llmApiKey.txt'), 'utf8').trim()).toBe(KEY)
    expect(existsSync(join(env, 'private', 'approvals', 'routines', 'weekly.txt'))).toBe(true)
    migrateUnit(units[0]) // run again: it resumes and finishes
    expect(appSettings().llmApiKey).toBe(KEY)
    expect(readFileSync(destOf(cfg, 'connectors/shop.json'), 'utf8')).toBe(CONN)
  }
})

test('migration copies by kind, with private modes, keeps the original and leaves the old folder untouched', () => {
  legacyInstall()
  const units = unitsOf(env, cfg)
  for (const u of units) migrateUnit(u)
  expect(readFileSync(join(cfg, 'secrets', 'llmApiKey.txt'), 'utf8').trim()).toBe(KEY)
  expect(readFileSync(join(cfg, 'secrets', 'browserToken.txt'), 'utf8').trim()).toBe(TOKEN)
  expect(readFileSync(join(cfg, 'secrets', 'connectors', 'shop.json'), 'utf8')).toBe(CONN)
  expect(existsSync(join(cfg, 'decisions', 'run-authority', '7.json'))).toBe(true)
  expect(existsSync(join(cfg, 'decisions', 'approvals', 'routines', 'weekly.txt'))).toBe(true)
  expect(existsSync(join(cfg, 'secrets', 'README.md'))).toBe(false)
  for (const f of ['secrets/llmApiKey.txt', 'decisions/run-authority/7.json', '.migrated'])
    expect(statSync(join(cfg, f)).mode & 0o777).toBe(0o600)
  expect(statSync(join(cfg, 'secrets')).mode & 0o777).toBe(0o700)
  expect(sha(join(env, 'private', 'llmApiKey.txt'))).toBe(sha(join(cfg, '.migration', 'original', 'llmApiKey.txt')))
  expect(appSettings().llmApiKey).toBe(KEY) // after: read from the config folder
  rmSync(join(env, 'private'), { recursive: true })
  expect(appSettings().llmApiKey).toBe(KEY) // and it no longer needs the old folder at all
})

test('a fresh installation never creates credentials in the data folder', () => {
  mkdirSync(join(env, 'workspace'), { recursive: true })
  saveSettings({ appearance: 'dark', llmApiKey: KEY })
  expect(appSettings().llmApiKey).toBe(KEY)
  expect(readFileSync(secretPath('llmApiKey.txt'), 'utf8').trim()).toBe(KEY)
  expect(secretPath('llmApiKey.txt').startsWith(cfg)).toBe(true)
  expect(existsSync(join(env, 'private'))).toBe(false)
  expect(holds(env, [KEY])).toEqual([])
  expect(statSync(secretPath('llmApiKey.txt')).mode & 0o777).toBe(0o600)
})

test('an agent confined to the data folder reaches no credential once the old folder is emptied, and a link into the config folder is refused', () => {
  legacyInstall()
  const units = unitsOf(env, cfg)
  for (const u of units) migrateUnit(u)
  expect(holds(env, [KEY, TOKEN, 'conn-secret-value-123']).length).toBeGreaterThan(0) // until the finish step the old files are still there
  for (const u of units) finishUnit(u, { confirm: 'VERIFIED' })
  expect(holds(env, [KEY, TOKEN, 'conn-secret-value-123'])).toEqual([])
  expect(walkConfined(env).some((f) => f.startsWith(cfg))).toBe(false)
  expect(appSettings().llmApiKey).toBe(KEY)
  // a planted link: a confined host would not follow it, but the migration refuses to call such an environment safe
  symlinkSync(join(cfg, 'secrets'), join(env, 'workspace', 'looks-innocent'))
  expect(walkConfined(env).some((f) => f.startsWith(cfg))).toBe(false)
  const pf = preflight(unitsOf(env, cfg))
  expect(pf.ok).toBe(false)
  expect(pf.problems.join(' ')).toMatch(/link into the config folder/)
})

test('a copy of the environment carries no credentials after the finish step', () => {
  legacyInstall()
  for (const u of unitsOf(env, cfg)) {
    migrateUnit(u)
    finishUnit(u, { confirm: 'VERIFIED' })
  }
  const copy = join(base, 'copy')
  cpSync(env, copy, { recursive: true })
  expect(holds(copy, [KEY, TOKEN, 'conn-secret-value-123'])).toEqual([])
})

test('finish refuses without the word, and removes nothing when a copy does not match', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  expect(() => finishUnit(main, {})).toThrow(/VERIFIED/)
  writeFileSync(join(cfg, 'secrets', 'llmApiKey.txt'), 'changed\n')
  expect(() => finishUnit(main, { confirm: 'VERIFIED' })).toThrow(/does not match/)
  expect(readFileSync(join(env, 'private', 'llmApiKey.txt'), 'utf8').trim()).toBe(KEY)
})

test('rollback restores the working configuration and removes only what the migration made', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  rmSync(join(env, 'private', 'connectors'), { recursive: true }) // a file lost since the snapshot is restored
  put(join(cfg, 'unrelated.txt'), 'not ours')
  const r = rollbackUnit(main)
  expect(r.restored).toBe(1)
  expect(r.conflicts).toEqual([])
  expect(existsSync(join(cfg, '.migrated'))).toBe(false)
  expect(existsSync(join(cfg, 'secrets', 'llmApiKey.txt'))).toBe(false)
  expect(readFileSync(join(cfg, 'unrelated.txt'), 'utf8')).toBe('not ours')
  expect(readFileSync(join(env, 'private', 'connectors', 'shop.json'), 'utf8')).toBe(CONN)
  expect(appSettings().llmApiKey).toBe(KEY)
})

test('rollback never loses a newer credential: a key rotated after the migration goes back, the old one is kept aside', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  saveSettings({ llmApiKey: 'sk-rotated-0123456789abcdefABCDEF' }) // the app now writes to the config folder
  put(join(cfg, 'secrets', 'connectors', 'new.json'), '{"env":{"X":"created-after"}}') // and a credential made after the migration
  const r = rollbackUnit(main)
  expect(r.movedBack.sort()).toEqual(['connectors/new.json', 'llmApiKey.txt'])
  expect(readFileSync(join(env, 'private', 'llmApiKey.txt'), 'utf8').trim()).toBe('sk-rotated-0123456789abcdefABCDEF')
  expect(readFileSync(join(env, 'private', 'connectors', 'new.json'), 'utf8')).toContain('created-after')
  expect(appSettings().llmApiKey).toBe('sk-rotated-0123456789abcdefABCDEF')
  const aside = readdirSync(join(cfg, '.migration', 'conflicts')).flatMap((d) =>
    readdirSync(join(cfg, '.migration', 'conflicts', d)),
  )
  expect(aside.length).toBeGreaterThan(0)
})

test('rollback reports a conflict and keeps both when private/ and the config folder both changed', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  writeFileSync(join(env, 'private', 'llmApiKey.txt'), 'sk-edited-in-private-0123456789abcdef\n')
  writeFileSync(join(cfg, 'secrets', 'llmApiKey.txt'), 'sk-edited-in-config-0123456789abcdef\n')
  const r = rollbackUnit(main)
  expect(r.conflicts.join(' ')).toMatch(/llmApiKey.txt: both/)
  expect(readFileSync(join(env, 'private', 'llmApiKey.txt'), 'utf8')).toContain('edited-in-private')
})

test('a file in private/ that changed since the snapshot is left alone by rollback and reported', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  writeFileSync(join(env, 'private', 'llmApiKey.txt'), 'sk-newer-0123456789abcdefABCDEF\n')
  const r = rollbackUnit(main)
  expect(r.conflicts.join(' ')).toMatch(/private\/ changed since the snapshot/)
  expect(readFileSync(join(env, 'private', 'llmApiKey.txt'), 'utf8')).toContain('newer')
})

test('an existing config folder: a different file there is never overwritten, a loose mode is refused, a link is refused', () => {
  legacyInstall()
  put(join(cfg, 'secrets', 'llmApiKey.txt'), 'sk-already-here-0123456789abcdefABCDEF\n')
  expect(preflight(unitsOf(env, cfg)).problems.join(' ')).toMatch(/already exists and differs/)
  expect(() => migrateUnit(unitsOf(env, cfg)[0])).toThrow(/not overwritten/)
  expect(readFileSync(join(cfg, 'secrets', 'llmApiKey.txt'), 'utf8')).toContain('already-here')
  rmSync(cfg, { recursive: true })
  mkdirSync(cfg, { mode: 0o755 })
  chmodSync(cfg, 0o755)
  expect(preflight(unitsOf(env, cfg)).problems.join(' ')).toMatch(/readable by others/)
})

test('links in private/ and unsafe paths are refused, and a credential that changes during the migration is not lost', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  put(join(base, 'outside.txt'), 'outside secret')
  symlinkSync(join(base, 'outside.txt'), join(env, 'private', 'sneaky.txt'))
  expect(preflight(unitsOf(env, cfg)).ok).toBe(false)
  expect(() => migrateUnit(main)).toThrow(/link/)
  expect(existsSync(join(cfg, 'secrets'))).toBe(false)
  rmSync(join(env, 'private', 'sneaky.txt'))
  // the app rotates the key between the snapshot and the marker
  let n = 0
  expect(() =>
    migrateUnit(main, (l) => {
      if (l === 'marker' && n++ === 0)
        writeFileSync(join(env, 'private', 'llmApiKey.txt'), 'sk-rotated-mid-0123456789abcdefABCDEF\n')
    }),
  ).toThrow(/changed during the migration/)
  expect(existsSync(join(cfg, '.migrated'))).toBe(false)
  expect(appSettings().llmApiKey).toBe('sk-rotated-mid-0123456789abcdefABCDEF') // still read from private/, nothing lost
  migrateUnit(main) // run again: the new value is the one carried over
  expect(readFileSync(join(cfg, 'secrets', 'llmApiKey.txt'), 'utf8')).toContain('rotated-mid')
})

test('a tampered state file with a path that climbs out is refused', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  const sf = join(cfg, '.migration', 'state.json')
  const st = JSON.parse(readFileSync(sf, 'utf8'))
  st.manifest['../../../escape.txt'] = 'x'
  writeFileSync(sf, JSON.stringify(st))
  expect(() => rollbackUnit(main)).toThrow(/unsafe path/)
})

test('an approval written inside the data folder cannot approve a routine once decisions live in the config folder', () => {
  legacyInstall()
  const [main] = unitsOf(env, cfg)
  migrateUnit(main)
  const source = '// daily — x\nasync () => 1'
  const hash = createHash('sha256').update(source).digest('hex')
  put(join(env, 'private', 'approvals', 'routines', 'r1.txt'), `${hash}\n`)
  put(join(env, 'workspace', 'approvals', 'routines', 'r1.txt'), `${hash}\n`)
  expect(isApproved('r1', source)).toBe(false)
  approve('r1', source)
  expect(isApproved('r1', source)).toBe(true)
  expect(lstatSync(join(cfg, 'decisions', 'approvals', 'routines', 'r1.txt')).isFile()).toBe(true)
})

test('preflight refuses a config folder inside the data folder', () => {
  mkdirSync(join(env, 'private'), { recursive: true })
  const pf = preflight(unitsOf(env, join(env, 'config')))
  expect(pf.ok).toBe(false)
})

test('preflight refuses a data folder that does not exist, so a missing folder is never migrated as empty', () => {
  const pf = preflight(unitsOf(join(base, 'gone'), cfg))
  expect(pf.ok).toBe(false)
  expect(pf.problems.join(' ')).toMatch(/does not exist/)
})
