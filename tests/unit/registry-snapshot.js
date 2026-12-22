// Tests that make the app complete its capability registry (a connected outside agent does) leave the shared registry exactly as they found it:
// what was registered when the snapshot was taken comes back as it was (even if replaced), and whatever was added is removed. Take the
// snapshot AFTER importing the app's modules: some register once, at import time, and must count as "found".
export function snapshotRegistry(reg) {
  const found = new Map(reg.list().map((c) => [c.id, c]))
  return () => {
    for (const c of reg.list()) if (!found.has(c.id)) reg.remove(c.id)
    for (const [id, c] of found) if (reg.get(id) !== c) reg.add(c, { replace: true })
  }
}
