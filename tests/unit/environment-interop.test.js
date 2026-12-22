// The environment is a folder any agent can use without Zod: Zod creates and runs it, a plain program (here standing in for an external agent) reads
// and changes the same files, and Zod sees the change with no import or sync. Credentials, approvals and the chats' own folder are never inside it.
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createZod } from '../../src/zod/zod.js'

let base
let env
const saved = { d: process.env.ZOD_DATA_DIR, c: process.env.ZOD_CONFIG_DIR, a: process.env.ZOD_AGENT_DB }
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'zod-interop-'))
  env = join(base, 'env')
  mkdirSync(env)
  process.env.ZOD_DATA_DIR = env
  process.env.ZOD_CONFIG_DIR = join(base, 'cfg')
})
afterEach(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', saved.d],
    ['ZOD_CONFIG_DIR', saved.c],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  if (saved.a === undefined) delete process.env.ZOD_AGENT_DB
  else process.env.ZOD_AGENT_DB = saved.a
  rmSync(base, { recursive: true, force: true })
})
const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const run = (cmd, args, input) => {
  const p = Bun.spawnSync([cmd, ...args], { stdin: Buffer.from(JSON.stringify(input)), stdout: 'pipe', stderr: 'pipe' })
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
}

test('A + C: Zod makes the environment, an outside program changes it, and Zod sees the change as it is', async () => {
  const { seedDataReadmes } = await import('../../src/server/core/data-readmes.js')
  const R = await import('../../src/server/schedules/routines.js')
  seedDataReadmes(env)
  mkdirSync(join(env, 'workspace', 'agents'), { recursive: true })
  writeFileSync(join(env, 'workspace', 'agents', 'shop.md'), 'the shop closes at six')
  mkdirSync(join(env, 'workspace'), { recursive: true })
  writeFileSync(
    join(env, 'workspace', 'projects.json'),
    JSON.stringify({ projects: [{ id: 'p1', name: 'shop', folder: '/x/shop' }], projOf: {} }),
  )
  R.save({ id: 'late-orders', source: '// weekdays 09:00 — count late orders\nasync () => 42', approved: true })
  expect((await R.run('late-orders', { attended: true })).run.status).toBe('ok')
  // "restart": nothing is held in memory, everything is read from the files again
  expect(readFileSync(join(env, 'workspace', 'agents', 'shop.md'), 'utf8')).toContain('the shop closes at six')
  expect(R.get('late-orders').source).toContain('count late orders')
  // an outside agent: reads ZOD.md, edits the memory file, adds a portable program, runs it with its own runtime
  expect(readFileSync(join(env, 'ZOD.md'), 'utf8')).toContain('Prove yourself to yourself')
  expect(readFileSync(join(env, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n')
  const memFile = join(env, 'workspace', 'agents', 'shop.md')
  writeFileSync(memFile, readFileSync(memFile, 'utf8').replace('six', 'seven'))
  mkdirSync(join(env, 'workspace', 'routines'), { recursive: true })
  writeFileSync(
    join(env, 'workspace', 'routines', 'total.py'),
    '# add the numbers\nimport sys, json\nd = json.load(sys.stdin)\nprint(json.dumps({"sum": sum(d["n"])}))\n',
  )
  writeFileSync(join(env, 'workspace', 'routines', 'total.sh'), '# say hello\ncat >/dev/null\necho \'{"hi":true}\'\n')
  expect(JSON.parse(run('python3', [join(env, 'workspace', 'routines', 'total.py')], { n: [1, 2, 3] }).out)).toEqual({
    sum: 6,
  })
  expect(JSON.parse(run('sh', [join(env, 'workspace', 'routines', 'total.sh')], {}).out)).toEqual({ hi: true })
  // back in Zod: no sync, no import
  expect(readFileSync(join(env, 'workspace', 'agents', 'shop.md'), 'utf8')).toContain('seven')
  const { filesList } = await import('../../src/server/agent/files-tools.js')
  const names = filesList('routines', env, join(env, 'workspace', 'routines')).map((e) => e.name)
  expect(names).toEqual(expect.arrayContaining(['total.py', 'total.sh']))
})

test('D + E: the portable folder holds no credentials, approvals or Pi state, and cannot approve itself', async () => {
  const { seedDataReadmes } = await import('../../src/server/core/data-readmes.js')
  const { saveSettings } = await import('../../src/server/core/settings.js')
  const R = await import('../../src/server/schedules/routines.js')
  const { agentStoragePath } = await import('../../src/server/agent/agent-folder.js')
  delete process.env.ZOD_AGENT_DB
  seedDataReadmes(env)
  saveSettings({ appearance: 'dark', llmApiKey: 'sk-secret-0123456789abcdefABCDEF' })
  R.save({ id: 'r', source: '// daily — x\nasync () => 1', approved: true })
  const files = walk(env)
  for (const f of files) expect(readFileSync(f, 'utf8')).not.toContain('sk-secret-0123456789')
  expect(files.some((f) => /private|approvals|run-authority/.test(f))).toBe(false)
  expect(agentStoragePath().startsWith(`${env}/`)).toBe(false) // Pi's own store is outside
  // approval is not a file in the environment: planting one there does not approve a changed routine
  const hash = (await import('node:crypto')).createHash('sha256').update('// daily — x\nasync () => 2').digest('hex')
  mkdirSync(join(env, 'workspace', 'approvals', 'routines'), { recursive: true })
  writeFileSync(join(env, 'workspace', 'approvals', 'routines', 'r.txt'), `${hash}\n`)
  expect(R.isApproved('r', '// daily — x\nasync () => 2')).toBe(false)
  // a link out of the folder and a path that climbs are refused by the files tools
  symlinkSync(base, join(env, 'workspace', 'out'))
  const { filesRead } = await import('../../src/server/agent/files-tools.js')
  expect(() => filesRead('workspace/out/cfg/x', 0, env, join(env, 'workspace', 'routines'))).toThrow()
  expect(() => filesRead('workspace/../../etc/passwd', 0, env, join(env, 'workspace', 'routines'))).toThrow()
})

test('the object describes the real environment, saying where each capability comes from, and runs nothing', () => {
  const zod = createZod({
    capabilities: { files: { read() {} }, mcp: { shop: {} }, app: { settings_get() {} } },
    describe: () => ({
      host: { name: 'Zod', provides: ['the agent loop'] },
      programs: [{ name: 'total.py', kind: 'program', run: 'terminal_run' }],
      limits: ['ask first'],
    }),
  })
  const e = zod.environment()
  expect(e.host.name).toBe('Zod')
  expect(Object.fromEntries(e.capabilities.map((c) => [c.family, c.from]))).toEqual({
    files: 'filesystem',
    mcp: 'connector',
    app: 'app capability, governed by approvals',
  })
  expect(e.programs.map((p) => p.name)).toContain('total.py')
  expect(e.inspect).toMatch(/outline/)
  for (const gone of ['act', 'reason', 'observe', 'llm', 'verify']) expect(zod[gone]).toBeUndefined()
})
