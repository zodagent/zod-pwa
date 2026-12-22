// by hand — version: nothing is lost when a file is changed. Every write keeps the old text under .history/<path>/ and can be undone or redone.
//   version("write", path, text)  keep the current text, then write the new one
//   version("list", path)         [{ n, at }] oldest first, and which one is applied now
//   version("undo", path) / version("redo", path) / version("restore", path, n)
// A version is a file .history/<path>/<n>.txt; .history/<path>/_at holds the number applied now. Restoring keeps what it replaces.
;async (input, ...rest) => {
  const [op, path, arg] = Array.isArray(input)
    ? input
    : input && typeof input === 'object'
      ? [input.op, input.path, input.arg]
      : [input, ...rest]
  // zod.files is the app's object api ({ path } -> { content }); the local host exposes positional capabilities.files. Work with both.
  const files = zod.files
    ? {
        read: async (p) => (await zod.files.read({ path: p })).content,
        list: async (d) => (await zod.files.list({ path: d })).map((x) => x.name),
        write: async (p, text) => zod.files.write({ path: p, content: String(text) }),
      }
    : zod.capabilities.files
  const dir = `.history/${path}`
  const read = async (p) => {
    try {
      return String(await files.read(p))
    } catch {
      return null
    }
  }
  const numbers = async () => {
    try {
      return (await files.list(dir))
        .map((n) => /^(\d+)\.txt$/.exec(n)?.[1])
        .filter(Boolean)
        .map(Number)
        .sort((a, b) => a - b)
    } catch {
      return []
    }
  }
  const keep = async (text) => {
    const all = await numbers()
    const n = (all.at(-1) ?? 0) + 1
    await files.write(`${dir}/${n}.txt`, text)
    await files.write(`${dir}/_at`, String(n))
    return n
  }
  const at = async () => Number(await read(`${dir}/_at`)) || 0
  const apply = async (n) => {
    const text = await read(`${dir}/${n}.txt`)
    if (text === null) throw new Error(`${path} has no version ${n}`)
    await files.write(path, text)
    await files.write(`${dir}/_at`, String(n))
    return { path, version: n }
  }
  if (op === 'write') {
    const current = await read(path)
    // the text on disk is kept first (as the newest version) unless it is already the applied one
    if (current !== null && current !== (await read(`${dir}/${await at()}.txt`))) await keep(current)
    await files.write(path, String(arg))
    await keep(String(arg))
    return { path, version: await at() }
  }
  if (op === 'list') return { path, applied: await at(), versions: (await numbers()).map((n) => ({ n })) }
  const all = await numbers()
  const here = await at()
  if (op === 'undo') {
    const prev = all.filter((n) => n < here).at(-1)
    if (prev === undefined) throw new Error(`${path} has nothing earlier to go back to`)
    return apply(prev)
  }
  if (op === 'redo') {
    const next = all.find((n) => n > here)
    if (next === undefined) throw new Error(`${path} has nothing later to go forward to`)
    return apply(next)
  }
  if (op === 'restore') {
    // what is on disk now is kept before it is replaced
    const current = await read(path)
    if (current !== null && current !== (await read(`${dir}/${here}.txt`))) await keep(current)
    return apply(Number(arg))
  }
  throw new Error('version(op, path, arg): op is write, list, undo, redo or restore')
}
