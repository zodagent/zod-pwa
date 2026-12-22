// by hand — check: prove a claim about files instead of asserting it. check({ file, exists?, contains?, json?: { "a.b": value } }) (or a list of those) reads the file, compares, and returns { ok, results: [{ claim, ok, actual }] }. Paths are inside the workspace, like settings.json or memory/x.md.
;async (spec) => {
  // zod.files is the app's object api ({ path } -> { content }); the local host exposes positional capabilities.files. Work with both.
  const files = zod.files
    ? {
        read: async (p) => (await zod.files.read({ path: p })).content,
        list: async (d) => (await zod.files.list({ path: d })).map((x) => x.name),
        write: async (p, text) => zod.files.write({ path: p, content: String(text) }),
      }
    : zod.capabilities.files
  const results = []
  for (const s of Array.isArray(spec) ? spec : [spec]) {
    let text = null
    try {
      text = String(await files.read(s.file))
    } catch {
      /* missing: the claims below say so */
    }
    const add = (claim, ok, actual) => results.push({ claim, ok: !!ok, actual })
    if ('exists' in s)
      add(
        `${s.file} ${s.exists ? 'exists' : 'does not exist'}`,
        (text !== null) === !!s.exists,
        text === null ? 'missing' : `${text.length} characters`,
      )
    if (s.contains !== undefined)
      add(
        `${s.file} contains ${JSON.stringify(s.contains)}`,
        text?.includes(s.contains),
        text === null ? 'missing' : 'text read',
      )
    if (s.json) {
      let doc = null
      try {
        doc = JSON.parse(text)
      } catch {
        /* not JSON: every claim below fails with actual undefined */
      }
      for (const [path, want] of Object.entries(s.json)) {
        const got = path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc)
        add(
          `${s.file}: ${path} is ${JSON.stringify(want)}`,
          JSON.stringify(got) === JSON.stringify(want),
          JSON.stringify(got),
        )
      }
    }
  }
  return { ok: results.length > 0 && results.every((r) => r.ok), results }
}
