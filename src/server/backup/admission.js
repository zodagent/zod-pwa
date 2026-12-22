import { isBusy } from '../../engine/busy.js'
import { enterMaintenance, leaveMaintenance } from '../core/maintenance.js'

const busyReason = async () =>
  isBusy() ? 'a run or a command is still working; stop it before making or restoring a backup' : ''

export async function withBackupAdmission(kind, run) {
  const busy = await busyReason()
  if (busy) throw new Error(busy)
  await enterMaintenance(kind)
  try {
    const started = await busyReason()
    if (started) throw new Error(started)
    return await run()
  } finally {
    leaveMaintenance()
  }
}
