import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'zod-backup-'))
const was = {
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_FILES_DIR: process.env.ZOD_FILES_DIR,
}
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_FILES_DIR = join(dir, 'files')
let db, B, backup, storage, maintenance, paths
beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  B = await import('../../../src/server/backup/backup.js')
  storage = await import('../../../src/server/agent/agent-folder.js')
  maintenance = await import('../../../src/server/core/maintenance.js')
  paths = await import('../../../src/server/core/data-root.js')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const put = (path, text) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}
const workspaceFile = (b, path) => {
  const f = b.files.workspace.find((x) => x.path === path)
  return f && Buffer.from(f.data, 'base64').toString('utf8')
}

test('a backup carries the workspace, the state, the chats and files, and no credential', async () => {
  db.saveSettings({
    theme: 'night',
    llmApiKey: 'sk-unit-secret-0123456789',
    eventAccess: { grants: [{ who: 'agent', companies: ['main'] }] },
  })
  const notes = await import('../../../src/server/core/notifications.js')
  notes.notificationsOp({ op: 'add', item: { id: 'n-1', title: 'Backed up', body: 'text' } })
  const { write } = await import('../../../src/server/core/workspace.js')
  write('todos/r1.md', '# To do\n\n- [x] check\n')
  put(
    paths.statePath('tools', 'policy.json'),
    JSON.stringify({ invoices_list: 'allow', apiKey: 'ghp_unit_secret_0123456789' }),
  )
  put(
    paths.statePath('run-events', 'r1.jsonl'),
    `${JSON.stringify({ id: 'e1', runId: 'r1', ts: 1, token: 'browser-secret' })}\n`,
  )
  put(paths.decisionPath('approvals', 'routines', 'x.txt'), 'abcdef')

  const built = await B.buildBackup()
  backup = built.backup
  expect(built.ok).toBe(true)
  expect(backup).toMatchObject({ app: 'zod-agent', format: 'zod-backup', version: 4, complete: true })
  expect(backup.document).toBeUndefined()
  expect(backup.kv).toBeUndefined()
  expect(backup.durable).toMatchObject({ version: 2 })
  // settings.json is in it, without the key; the key stays in the config folder
  expect(workspaceFile(backup, 'settings.json')).toContain('"theme": "night"')
  expect(workspaceFile(backup, 'settings.json')).not.toContain('llmApiKey')
  expect(backup.files.workspace.map((f) => f.path)).toEqual(
    expect.arrayContaining(['notifications/n-1.json', 'todos/r1.md']),
  )
  // the state is in it, scrubbed
  const state = Object.fromEntries(
    backup.files.state.map((f) => [f.path, Buffer.from(f.data, 'base64').toString('utf8')]),
  )
  expect(JSON.parse(state['tools/policy.json'])).toEqual({ invoices_list: 'allow' })
  expect(state['run-events/r1.jsonl']).not.toContain('browser-secret')
  // nothing from the config folder anywhere
  const serialized = JSON.stringify(backup)
  for (const secret of ['sk-unit-secret', 'ghp_unit_secret', 'browser-secret', 'abcdef'])
    expect(serialized).not.toContain(secret)
  expect(backup.notes.join(' ')).toMatch(/No credentials/)
  expect(backup.notes.join(' ')).toMatch(/Restart Zod/)
})

test('restoring replaces the workspace and the state whole, leaves the decisions alone, and requires restart', async () => {
  const keyNow = db.appSettings().llmApiKey
  expect(keyNow).toBe('sk-unit-secret-0123456789')
  db.saveSettings({ theme: 'changed', llmApiKey: keyNow })
  put(paths.statePath('tools', 'extra.json'), '{}')
  put(paths.decisionPath('approvals', 'routines', 'y.txt'), 'kept')

  const restored = await B.restoreBackup(backup)
  expect(restored.files).toMatchObject({ attachments: 0, checkpoints: 0 })
  expect(restored.files.workspace).toBeGreaterThan(0)
  expect(restored.files.state).toBeGreaterThan(0)
  expect(restored.restartRequired).toBe(true)
  expect(restored.restartMessage).toMatch(/Restart Zod/)
  expect(db.appSettings().theme).toBe('night')
  expect(db.appSettings().llmApiKey).toBe(keyNow) // the key on this computer was never in the backup and is still here
  expect(existsSync(paths.statePath('tools', 'extra.json'))).toBe(false) // the state is exactly what the backup held
  expect(JSON.parse(readFileSync(paths.statePath('tools', 'policy.json'), 'utf8'))).toEqual({ invoices_list: 'allow' })
  expect(readdirSync(paths.decisionPath('approvals', 'routines')).sort()).toEqual(['x.txt', 'y.txt']) // the decisions are untouched
})

test('a state file that holds a credential as plain text is left out, named in the warnings, and the rest is backed up', async () => {
  put(paths.statePath('notes.txt'), 'password: not-a-real-secret-value\n')
  try {
    const built = await B.buildBackup()
    expect(built.backup.complete).toBe(false)
    expect(JSON.stringify(built)).not.toContain('not-a-real-secret-value')
    expect(built.warnings.join(' ')).toMatch(/state\/notes\.txt was left out of the backup/)
    expect(built.backup.files.workspace.length).toBeGreaterThan(0) // the rest is still carried, not refused with it
  } finally {
    rmSync(paths.statePath('notes.txt'), { force: true })
  }
})

test('a routine file that holds a credential is left out, named in the warnings, and the rest is backed up', async () => {
  const ws = await import('../../../src/server/core/workspace.js')
  db.saveSettings({ theme: 'credential-check' })
  ws.write(
    'routines/leaky.js',
    '// by hand — leaks\nasync () => { const apiKey = "not-a-real-secret"; return apiKey }\n',
  )
  try {
    const built = await B.buildBackup()
    expect(built.backup.complete).toBe(false)
    expect(JSON.stringify(built)).not.toContain('not-a-real-secret')
    expect(built.warnings.join(' ')).toMatch(/workspace\/routines\/leaky\.js was left out of the backup/)
    expect(built.backup.files.workspace.some((f) => f.path === 'settings.json')).toBe(true)
  } finally {
    ws.remove('routines/leaky.js')
  }
})

test('a chat that holds a credential is left out of the backup, named in the warnings, and every other chat is backed up', async () => {
  const chats = join(storage.agentStoragePath(), 'chats')
  put(join(chats, 'fine.md'), '# fine\n\nhello there\n')
  put(join(chats, 'leaky.md'), '# leaky\n\nmy key is api_key = "k9f3a7c1e5b24d6890aa1122bb33cc44" ok\n')
  try {
    const built = await B.buildBackup()
    expect(built.backup.durable.files['chats/leaky.md']).toBeUndefined()
    expect(built.backup.durable.files['chats/fine.md']).toContain('hello there')
    expect(built.warnings.join(' ')).toMatch(/chats\/leaky\.md was left out of the backup/)
    expect(JSON.stringify(built)).not.toContain('k9f3a7c1e5b24d6890aa1122bb33cc44')
  } finally {
    rmSync(join(chats, 'leaky.md'), { force: true })
    rmSync(join(chats, 'fine.md'), { force: true })
  }
})

test('path traversal in checkpoint or attachment paths is refused before any restore write', async () => {
  db.saveSettings({ theme: 'before-traversal' })
  const checkpoint = structuredClone(backup)
  checkpoint.files = {
    attachments: [],
    checkpoints: [
      {
        hash: 'aaaaaaaaaaaa',
        id: 'safe1',
        manifest: { id: 'safe1', folder: join(dir, 'workspace'), entries: [] },
        files: [{ path: '../../escaped.txt', data: Buffer.from('escape').toString('base64') }],
      },
    ],
  }
  await expect(B.restoreBackup(checkpoint)).rejects.toThrow(/unsafe path/)
  expect(db.appSettings().theme).toBe('before-traversal')
  expect(existsSync(join(dir, 'escaped.txt'))).toBe(false)

  const attachment = structuredClone(backup)
  attachment.files = {
    attachments: [
      {
        id: '0123456789abcdef',
        name: '../escaped.txt',
        meta: { id: '0123456789abcdef', name: '../escaped.txt', size: 6 },
        data: Buffer.from('escape').toString('base64'),
      },
    ],
    checkpoints: [],
  }
  await expect(B.restoreBackup(attachment)).rejects.toThrow(/attachment metadata is invalid/)
  expect(db.appSettings().theme).toBe('before-traversal')
})

test('only this version of the format is restored: an older or newer file, or any other file, is refused and nothing is written', async () => {
  const before = db.appSettings().theme
  await expect(B.restoreBackup({ ...structuredClone(backup), version: 3 })).rejects.toThrow(/restores version 4 only/)
  await expect(B.restoreBackup({ ...structuredClone(backup), version: 99 })).rejects.toThrow(/newer Zod/)
  await expect(B.restoreBackup({ settings: { theme: 'x' }, agents: [] })).rejects.toThrow(/Not a Zod backup file/)
  expect(db.appSettings().theme).toBe(before)
})

test('a backup that names a part this version of Zod does not have says so instead of pretending', async () => {
  const restored = await B.restoreBackup({ ...backup, plugins: { 'not-installed': { data: 1 } } })
  expect(restored.plugins).toEqual([])
  expect(restored.warnings.join(' ')).toMatch(/not a part of this version/)
})

test('a backup object that is not an object is refused', async () => {
  await expect(B.restoreBackup(null)).rejects.toThrow(/Not a valid backup/)
  await expect(B.restoreBackup([])).rejects.toThrow(/Not a valid backup/)
  await expect(B.restoreBackup({ ...backup, version: 5 })).rejects.toThrow(/newer Zod/)
})

test('the chats folder round-trips through its own files, and a restore keeps what was there beside it', async () => {
  const source = join(dir, 'agent-source')
  const target = join(dir, 'agent-target')
  put(join(source, 'chats', 'c1.md'), '# a chat\n\n## user\n\ndurable note\n')
  const snapshot = await storage.snapshotAgentStorage(source)
  expect(Object.keys(snapshot.files).length).toBeGreaterThan(0)
  expect(Object.values(snapshot.files).join('\n')).toContain('durable note')
  put(join(target, 'chats', 'old.md'), 'older')
  const restored = await storage.restoreAgentSnapshot(snapshot, target)
  expect(restored.files).toBe(Object.keys(snapshot.files).length)
  expect(await storage.snapshotAgentStorage(target)).toEqual(snapshot)
  expect(existsSync(source)).toBe(true)
  expect(readdirSync(dir).some((n) => n.startsWith('agent-target.before-restore-'))).toBe(true)
})

test('backup admission refuses while work is running and always releases maintenance', async () => {
  const { withBackupAdmission } = await import('../../../src/server/backup/admission.js')
  const { setBusyProbe } = await import('../../../src/engine/busy.js')
  const release = maintenance.admitNormalOperation()
  const entering = maintenance.enterMaintenance('backup')
  expect(maintenance.maintenanceActive()).toBe(true)
  expect(() => maintenance.admitNormalOperation()).toThrow(/making a backup/)
  release()
  await entering
  maintenance.leaveMaintenance()
  expect(maintenance.maintenanceActive()).toBe(false)
  await expect(
    withBackupAdmission('backup', async () => {
      throw new Error('admission test failure')
    }),
  ).rejects.toThrow('admission test failure')
  expect(maintenance.maintenanceActive()).toBe(false)

  let busy = true
  setBusyProbe(() => busy)
  try {
    await expect(B.buildBackup()).rejects.toThrow(/still working/)
    await expect(B.restoreBackup(backup)).rejects.toThrow(/still working|running/)
    expect(maintenance.maintenanceActive()).toBe(false)
    busy = false
  } finally {
    setBusyProbe(() => false)
  }
  expect((await B.buildBackup()).backup.version).toBe(B.BACKUP_VERSION)
})

test('the workspace (plain files) is in the backup, and a restore makes the folder exactly what the backup held', async () => {
  const ws = await import('../../../src/server/core/workspace.js')
  ws.write('agents/kept.md', 'Prefers orders on Fridays')
  const built = await B.buildBackup()
  const file = built.backup.files.workspace.find((f) => f.path === 'agents/kept.md')
  expect(Buffer.from(file.data, 'base64').toString('utf8')).toContain('Prefers orders on Fridays')
  // changed after the backup: one changed, one added by hand
  ws.write('agents/kept.md', 'Something newer')
  ws.write('agents/extra.md', 'not in the backup')
  await B.restoreBackup(built.backup)
  expect(ws.read('agents/kept.md')).toBe('Prefers orders on Fridays')
  expect(ws.read('agents/extra.md')).toBeNull()
  // a path that leaves the folder is refused before anything is written
  const bad = structuredClone(built.backup)
  bad.files.workspace.push({ path: '../escape.md', data: Buffer.from('x').toString('base64') })
  await expect(B.restoreBackup(bad)).rejects.toThrow(/unsafe path/)
  ws.remove('agents/kept.md')
})

test('routines are files in the workspace and the notes of their runs are in state: both are in the backup, and a restore brings back exactly them (approval stays behind)', async () => {
  const routines = await import('../../../src/server/schedules/routines.js')
  const source = '// weekdays 09:00 — save the overdue list\nasync () => 1\n'
  expect(routines.save({ id: 'overdue', source, approved: true }).routine).toMatchObject({ when: 'weekdays 09:00' })
  routines.save({ id: 'overdue', on: false })
  const { statePath } = await import('../../../src/server/core/data-root.js')
  const { writeJson } = await import('../../../src/server/core/files.js')
  writeJson(statePath('routines', 'overdue.json'), {
    runs: [{ startedAt: '2026-12-01T09:00:00.000Z', finishedAt: '2026-12-01T09:00:01.000Z', status: 'ok', result: 1 }],
  })
  const built = await B.buildBackup()
  const paths = built.backup.files.workspace.map((f) => f.path)
  expect(paths).toContain('routines/overdue.js')
  expect(paths).toContain('routines/overdue.off')
  expect(built.backup.files.state.map((f) => f.path)).toContain('routines/overdue.json')
  routines.remove('overdue')
  expect(routines.get('overdue')).toBeNull()
  await B.restoreBackup(built.backup)
  const back = routines.get('overdue')
  expect(back).toMatchObject({ source, enabled: false, when: 'weekdays 09:00' })
  expect(routines.runs('overdue')[0]).toMatchObject({ status: 'ok', result: 1 })
  // approval lives in the config folder, not in the folder that is backed up: a restored (or hand-copied) file asks again
  expect(routines.isApproved('overdue', back.source)).toBe(false)
  routines.remove('overdue')
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_FILES_DIR', was.ZOD_FILES_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
