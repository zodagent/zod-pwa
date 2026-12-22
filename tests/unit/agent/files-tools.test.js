import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let dir
let base
let own
const was = {
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  HOME: process.env.HOME,
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DB_PATH: process.env.ZOD_DB_PATH,
  ZOD_EAGER_TOOLS: process.env.ZOD_EAGER_TOOLS,
}
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'zod-files-tools-'))
  process.env.ZOD_DATA_DIR = join(dir, 'data')
  process.env.HOME = join(dir, 'home')
  process.env.ZOD_AGENT_DB = join(dir, 'agent')
  process.env.ZOD_DB_PATH = join(dir, 'db')
  base = join(dir, 'data')
  own = join(base, 'workspace', 'routines')
  for (const d of ['workspace/chats', 'state', 'private']) mkdirSync(join(base, d), { recursive: true })
  writeFileSync(join(base, 'private/key.txt'), 'secret')
  writeFileSync(join(base, 'workspace/chats/a.md'), '# A\n')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('routines: the shipped ones are listed with what they do, and the owner’s file of the same name replaces them', async () => {
  const { listRoutineFiles, readRoutineFile } = await import('../../../src/server/core/routine-files.js')
  const shipped = listRoutineFiles(own)
  const version = shipped.find((s) => s.name === 'version')
  expect(version).toMatchObject({ own: false })
  expect(version.doc).toMatch(/nothing is lost/)
  mkdirSync(own, { recursive: true })
  writeFileSync(join(own, 'version.js'), '// my own version\nasync () => 1\n')
  writeFileSync(join(own, 'mine.js'), '// says hi\nasync () => "hi"\n')
  writeFileSync(join(own, 'Bad Name.js'), '// ignored\n')
  const now = listRoutineFiles(own)
  expect(now.find((s) => s.name === 'version')).toMatchObject({ own: true, doc: 'my own version' })
  expect(now.find((s) => s.name === 'mine').doc).toBe('says hi')
  expect(now.some((s) => s.name === 'Bad Name')).toBe(false)
  expect(now.length).toBe(shipped.length + 1)
  expect(readRoutineFile('nope', own)).toBeNull()
  rmSync(join(own, 'version.js'))
  expect(readRoutineFile('version', own).own).toBe(false)
})

test('files_list, files_read and files_write follow the files API rules', async () => {
  const { filesList, filesRead, filesWrite } = await import('../../../src/server/agent/files-tools.js')
  expect(filesList('', base, own).map((e) => e.name)).toEqual(['workspace/', 'chats/', 'routines/', 'state/'])
  expect(filesList('workspace/chats', base, own).map((e) => e.name)).toEqual(['a.md'])
  expect(filesList('routines', base, own).some((e) => e.name === 'version.js')).toBe(true)
  expect(filesRead('workspace/chats/a.md', 0, base, own).content).toBe('# A\n')
  expect(filesRead('routines/version.js', 0, base, own).content).toMatch(/version/)
  expect(() => filesRead('private/key.txt', 0, base, own)).toThrow()
  expect(() => filesRead('workspace/../private/key.txt', 0, base, own)).toThrow()
  expect(() => filesList('private', base, own)).toThrow()
  expect(filesWrite('workspace/memory/m.md', 'remember', base, own)).toMatchObject({ written: 'workspace/memory/m.md' })
  expect(readFileSync(join(base, 'workspace/memory/m.md'), 'utf8')).toBe('remember')
  expect(() => filesWrite('state/queue.json', '{}', base, own)).toThrow(/read/)
  expect(() => filesWrite('private/x', 'x', base, own)).toThrow()
  expect(() => filesWrite('workspace', 'x', base, own)).toThrow()
  expect(() => filesWrite('workspace/settings.json', '{"yolo":true}', base, own)).toThrow(/person/)
  expect(filesWrite('workspace/settings.json', '{"appearance":"light"}', base, own).written).toBe(
    'workspace/settings.json',
  )
  expect(() =>
    filesWrite('workspace/settings.json', '{"appearance":"light","llmBaseUrl":"http://x"}', base, own),
  ).toThrow(/person/)
  expect(filesWrite('routines/greet.js', '// greets\nasync () => 1\n', base, own).written).toBe('routines/greet.js')
  expect(existsSync(join(own, 'greet.js'))).toBe(true)
  expect(() => filesWrite('routines/../x.js', 'x', base, own)).toThrow()
})

test('the model has four tools and approvals still gate files_write and terminal_run', async () => {
  const H = await import('../../../src/server/agent/agent-parts.js')
  expect([...H.CORE].sort()).toEqual(['files_list', 'files_read', 'routine_run', 'routine_save'])
  const { governTools } = await import('../../../src/server/capability/declared.js')
  const { governedTerminal } = await import('../../../src/server/capability/families.js')
  const { filesTools } = await import('../../../src/server/agent/files-tools.js')
  const { registry } = await import('../../../src/server/capability/bridge.js')
  const tools = governTools([...filesTools(), ...governedTerminal()])
  expect(tools.map((t) => t.name)).toEqual(
    expect.arrayContaining(['files_list', 'files_read', 'files_write', 'terminal_run']),
  )
  const decide = (id, args) => registry.decide(registry.get(id), args, {})
  expect(decide('files.read', { path: 'workspace/chats/a.md' }).do).toBe('allow')
  expect(decide('files.list', {}).do).toBe('allow')
  expect(decide('files.write', { path: 'workspace/m.md', content: 'x' }).do).toBe('ask')
  expect(decide('terminal.run', { command: 'rm -rf build' }).do).toBe('ask')
})

test('only the four are offered; every other tool is deferred, and nothing can search for it', async () => {
  const H = await import('../../../src/server/agent/agent-parts.js')
  const prev = process.env.ZOD_EAGER_TOOLS
  process.env.ZOD_EAGER_TOOLS = '' // tests offer everything; this one looks at what the app offers
  try {
    const ext = H.lazy({
      tools: [
        'files_list',
        'files_read',
        'files_write',
        'routine_run',
        'routine_save',
        'terminal_run',
        'terminal_list',
        'app_set_setting',
        'web_search',
      ].map((name) => ({ name })),
    })
    const offered = ext.tools.filter((t) => !t.deferred).map((t) => t.name)
    expect(offered.sort()).toEqual(['files_list', 'files_read', 'routine_run', 'routine_save'])
    expect(ext.tools.some((t) => t.name === 'tool_search')).toBe(false)
  } finally {
    process.env.ZOD_EAGER_TOOLS = prev
  }
})

test('files_list routines also shows programs in other languages, with what they do and how to run them', async () => {
  const { filesList } = await import('../../../src/server/agent/files-tools.js')
  mkdirSync(own, { recursive: true })
  writeFileSync(join(own, 'tidy.py'), '#!/usr/bin/env python3\n# sort a folder by year\nprint("{}")\n')
  writeFileSync(join(own, 'wipe.sh'), '# effects: write\necho ok\n')
  const names = filesList('routines', undefined, own).map((e) => e.name)
  expect(names).toContain('tidy.py')
  const py = filesList('routines', undefined, own).find((e) => e.name === 'tidy.py')
  expect(py.what).toBe('sort a folder by year')
  expect(py.run).toMatch(/terminal_run/)
})

test('a settings.json value the Settings page cannot take is refused with the allowed values, and a valid one is written', async () => {
  const { filesWrite } = await import('../../../src/server/agent/files-tools.js')
  const bad = () => filesWrite('workspace/settings.json', '{"colorTheme":"calm forrest at night"}', base, own)
  expect(bad).toThrow(/use one of default.*nearest: calm forest at night/)
  expect(() => filesWrite('workspace/settings.json', '{"appearance":"lite"}', base, own)).toThrow(
    /appearance cannot be "lite"/,
  )
  expect(() => filesWrite('workspace/settings.json', '{"sound":"yes"}', base, own)).toThrow(/must be true or false/)
  expect(
    filesWrite(
      'workspace/settings.json',
      '{"colorTheme":"calm forest at night","appearance":"light","someOtherKey":1}',
      base,
      own,
    ).written,
  ).toBe('workspace/settings.json')
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['HOME', was.HOME],
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DB_PATH', was.ZOD_DB_PATH],
    ['ZOD_EAGER_TOOLS', was.ZOD_EAGER_TOOLS],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
