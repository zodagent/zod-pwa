// ── Backup and restore: one file that can rebuild an install ─────────────────────────────────────────────────────────────────────────────────────
// The public facade validates the envelope. v3 orchestration lives in orchestrate.js; the state, files,
// files and agent-storage helpers own their individual formats. Restore preflights every section before the first write.

import { withBackupAdmission } from './admission.js'
import { BACKUP_FORMAT, BACKUP_VERSION, buildV3Backup, restoreV3Backup } from './orchestrate.js'

export { BACKUP_FORMAT, BACKUP_VERSION } from './orchestrate.js'

export async function buildBackup() {
  return withBackupAdmission('backup', buildV3Backup)
}

// Restore one backup object: this build's own format and version only (an older or newer file is refused, never half-read).
export async function restoreBackup(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Not a valid backup file')
  // The answer of GET /api/backup saved as it came ({ ok, backup, warnings }): the backup is inside it.
  if (
    data.ok !== undefined &&
    data.backup &&
    typeof data.backup === 'object' &&
    !Array.isArray(data.backup) &&
    data.format === undefined
  )
    data = data.backup
  if (data.format !== BACKUP_FORMAT) throw new Error('Not a Zod backup file (choose the file a backup made)')
  const version = Number(data.version)
  if (!Number.isInteger(version) || version < 1) throw new Error('Not a valid backup version')
  if (version > BACKUP_VERSION)
    throw new Error(`This backup was made by a newer Zod (version ${version}); update Zod before restoring it`)
  if (version < BACKUP_VERSION)
    throw new Error(`This backup is version ${version}; this Zod restores version ${BACKUP_VERSION} only`)
  const warnings = []
  return withBackupAdmission('restore', () => restoreV3Backup(data, warnings))
}

// What the Settings page can say before a restore, without reading a file's contents into a toast.
export const backupContents = () => ({
  workspace: 'chats, routines, agents, settings, notifications and to-do lists: the plain files in workspace/',
  state: "the app's own small files in state/ (tool settings, runs and their events, extensions)",
  durable: 'the chats (readable text) in a separate envelope of their own files',
  files: 'filesystem attachments and checkpoints, restored through path-safe staging',
  plugins: "each installed plugin's own data (through its backup hook)",
  secrets:
    'none: provider keys, tokens, MCP credentials and approvals stay in the private config folder (outside the data folder), which is never backed up or restored',
  restart: 'a restore never runs or resumes work; restart Zod afterward',
})
