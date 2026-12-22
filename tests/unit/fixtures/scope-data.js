// A test file that needs a data folder of its own must not leave it behind for the next file: bun loads every file's top level before the
// tests run, so a bare `process.env.ZOD_DATA_DIR = ...` is what the NEXT file's imports and tests find. Set it while this file's modules
// load, put the old value back (`loaded`), and hold it only while this file's tests run (`enter` / `leave`).
export function scopeData(dir) {
  const prev = process.env.ZOD_DATA_DIR
  const set = (v) => {
    if (v === undefined) delete process.env.ZOD_DATA_DIR
    else process.env.ZOD_DATA_DIR = v
  }
  set(dir)
  return { loaded: () => set(prev), enter: () => set(dir), leave: () => set(prev) }
}
