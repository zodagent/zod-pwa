let mode = null
let admissions = 0
let drained = null

export const maintenanceActive = () => mode !== null
export const maintenanceMode = () => mode

export function admitNormalOperation() {
  if (mode) assertNormalOperation()
  admissions++
  let released = false
  return () => {
    if (released) return
    released = true
    if (--admissions === 0 && drained) {
      const resolve = drained
      drained = null
      resolve()
    }
  }
}

export async function enterMaintenance(kind) {
  if (mode) throw new Error(`a ${mode} is already in progress`)
  mode = String(kind || 'maintenance')
  if (admissions) await new Promise((resolve) => (drained = resolve))
}

export function leaveMaintenance() {
  mode = null
  drained = null
}

export function assertNormalOperation() {
  if (mode)
    throw new Error(`Zod is ${mode === 'restore' ? 'restoring a backup' : 'making a backup'}; wait for it to finish`)
}
