// zod.js: the Zod object, in one file. Read this file and you can operate Zod.
//
//   PROMPT        what the model is told (ZOD.md, beside this file: the one copy)
//   INSTRUCTIONS  the short form an embedding agent gets from zod.instructions
//   createZod     the object: help / inspect / outline / source, extend, execute, save / load
//
// There is no loop here: the host's agent (Pi Durable in the app, or any other) chooses what to do, and calls the object. Everything else is
// the host's too: the model, the sandbox, the files, the approvals. Security is enforced in code here and in the host, never by instructions
// alone.
import ZOD_MD from './ZOD.md' with { type: 'text' }

/** What every agent is told Zod is: src/zod/ZOD.md, the one copy. The app, the MCP server and the files an environment shows to other hosts all come from it. */
export const PROMPT = ZOD_MD.trim()

const CORE = [
  'instructions',
  'permissions',
  'help',
  'environment',
  'inspect',
  'outline',
  'source',
  'extend',
  'execute',
  'save',
  'load',
]

const INSTRUCTIONS = `You are operating ZOD. This object is your whole environment.
Look with zod.outline(path, { depth }) (a short tree, never the whole object), then zod.inspect(path) and zod.source(path) for one part.
Use its functions to act. Add what is missing with zod.extend(path, source).
Protected core functions cannot be replaced. Restricted actions ask the user first.
Explain what you do and verify results by reading them back.`

const walk = (root, path) => (path ? path.split('.') : []).reduce((o, k) => (o == null ? undefined : o[k]), root)

const describe = (value) => {
  if (typeof value === 'function')
    return {
      type: 'function',
      arity: value.length,
      doc: value.doc || '',
      ...(value.contract ? { contract: value.contract } : {}),
    }
  if (Array.isArray(value)) return { type: 'array', length: value.length }
  if (value && typeof value === 'object') return { type: 'object', keys: Object.keys(value) }
  return { type: typeof value, value }
}

/**
 * @param {object} host what the environment supplies
 *   execute(source, zod, { signal }) -> value  how an action's source runs (the host's: sandbox, or localExec for a trusted owner)
 *   timeoutMs       per-action limit (default 60s)
 *   capabilities   -> { files: {...}, browser: {...} } real functions for this environment
 *   store          -> { get(k), set(k, v) } durable key/value (files, localStorage)
 *   compile(source, zod, path) -> value  turns extension source at `path` into a value (the host's, like execute)
 *   approve(action)-> boolean | Promise<boolean>  user decision for restricted actions
 */
export function createZod(host = {}) {
  // The core never evaluates code. Whatever turns source into a value, or runs an action, is the host's: the sandbox in the app,
  // `localExec()` for a trusted standalone owner (host.js). Without one, extend and execute refuse.
  const unavailable = () => {
    throw new Error('this host did not supply execute/compile, so source cannot run here')
  }
  const compile = host.compile || unavailable
  const sources = {} // path -> source text, so extensions are inspectable and can be restored
  const routineFiles = {} // path -> source of a routine file (loaded from the host each time)
  const zod = {
    instructions: host.instructions || INSTRUCTIONS,
    state: {},
    capabilities: host.capabilities || {},
    code: {},
    agents: {},
    permissions: {
      restricted: new Set(host.restricted || ['extend']),
      async check(action) {
        if (!zod.permissions.restricted.has(action)) return true
        return (await host.approve?.(action)) === true
      },
    },

    // Self-description: what is here, and how each piece works.
    help() {
      return {
        instructions: zod.instructions,
        core: CORE,
        capabilities: Object.keys(zod.capabilities),
        code: Object.keys(zod.code),
        agents: Object.keys(zod.agents),
        state: Object.keys(zod.state),
      }
    },
    // What this environment really is right now, compactly, with where each thing comes from: the host (the agent's own loop), the
    // filesystem, a connector, or an app capability, and for each program how it is run. It describes; it never runs anything.
    environment() {
      const FILESYSTEM = new Set(['files'])
      const base = host.describe?.() || {}
      return {
        what: 'A Zod environment: ordinary files that any agent can read; the host runs the agent. Read ZOD.md.',
        host: base.host || { name: 'unknown', provides: [] },
        folders: base.folders || [],
        capabilities: Object.keys(zod.capabilities).map((family) => ({
          family,
          from: FILESYSTEM.has(family)
            ? 'filesystem'
            : family === 'mcp'
              ? 'connector'
              : 'app capability, governed by approvals',
          actions: Object.keys(zod.capabilities[family] || {}).length,
        })),
        programs: [
          ...Object.keys(zod.code.routines || {}).map((name) => ({
            name,
            kind: 'routine',
            run: base.routineRun || 'host runs it with the zod global',
            doc: zod.code.routines[name]?.doc || '',
          })),
          ...(base.programs || []),
        ],
        code: Object.keys(zod.code),
        state: Object.keys(zod.state),
        limits: base.limits || [],
        inspect: 'zod.outline(path) for a short tree, zod.inspect(path), zod.source(path) for the implementation',
      }
    },
    inspect: (path = '') => describe(walk(zod, path)),
    // A bounded look at the object: `depth` levels below `path`, at most `maxKeys` names per level and `maxChars` in all, so the
    // answer stays small however big the object grows. What is cut is counted ("+12 more"), and inspect(path) goes deeper.
    outline(path = '', { depth = 2, maxKeys = 12, maxChars = 2000 } = {}) {
      const lines = []
      let used = 0
      const add = (indent, text) => {
        const line = `${'  '.repeat(indent)}${text}`
        if (used + line.length > maxChars) return false
        lines.push(line)
        used += line.length + 1
        return true
      }
      const visit = (value, name, level) => {
        const d = describe(value)
        if (d.type === 'function')
          return add(level, `${name}(${d.arity})${d.doc ? ` - ${String(d.doc).slice(0, 80)}` : ''}`)
        if (d.type === 'object') {
          if (!add(level, `${name}: ${d.keys.length} keys`)) return false
          if (level >= depth) return true
          for (const k of d.keys.slice(0, maxKeys)) if (!visit(value[k], k, level + 1)) return false
          if (d.keys.length > maxKeys) add(level + 1, `+${d.keys.length - maxKeys} more`)
          return true
        }
        return add(level, d.type === 'array' ? `${name}: array of ${d.length}` : `${name}: ${d.type}`)
      }
      const at = walk(zod, path)
      if (at === undefined) return `zod.${path} does not exist`
      visit(at, path || 'zod', 0)
      if (used >= maxChars - 20) lines.push('… (cut: ask for a deeper path)')
      return lines.join('\n')
    },
    source(path) {
      if (sources[path] || routineFiles[path]) return sources[path] || routineFiles[path]
      const v = walk(zod, path)
      if (typeof v === 'function') return v.script ?? v.toString() // a function may carry the program it runs
      return undefined
    },

    // The AI grows the system. Allowed under `code.*` and `state.*` only, and only if approved.
    async extend(path, source) {
      const [root, ...rest] = path.split('.')
      if (!rest.length || !['code', 'state', 'agents'].includes(root))
        throw new Error(`cannot extend ${path}: only code.*, state.* and agents.* are open`)
      if (!(await zod.permissions.check('extend'))) throw new Error(`extend ${path} was not approved`)
      const value = compile(source, zod, path)
      const parent = rest.slice(0, -1).reduce((o, k) => (o[k] ??= {}), zod[root])
      parent[rest.at(-1)] = value
      sources[path] = source
      return describe(value)
    },

    /** Run one action's source against the object. Errors and timeouts are observations, not crashes. */
    async execute(action, { signal, timeoutMs = host.timeoutMs ?? 60_000 } = {}) {
      let timer
      const stop = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs)
        signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
      })
      try {
        // extension is the one thing an action can ask of the core itself; it goes through extend(), so it is approved and bounded
        const work =
          action.type === 'extend'
            ? zod.extend(action.path, action.source)
            : (host.execute || unavailable)(action.source, zod, { signal })
        work.catch?.(() => {}) // a late failure after a timeout is not an unhandled rejection
        return { ok: true, result: await Promise.race([work, stop]) }
      } catch (e) {
        return { ok: false, error: String(e?.message || e) }
      } finally {
        clearTimeout(timer)
      }
    },

    // Persistence: data and source survive; live resources (capabilities) come from the host again.
    async save() {
      await host.store?.set('zod', JSON.stringify({ state: zod.state, sources }))
    },
    async load() {
      const raw = await host.store?.get('zod')
      if (!raw) return false
      const saved = JSON.parse(raw)
      Object.assign(zod.state, saved.state)
      for (const [path, source] of Object.entries(saved.sources || {})) {
        const [root, ...rest] = path.split('.')
        const parent = rest.slice(0, -1).reduce((o, k) => (o[k] ??= {}), zod[root])
        parent[rest.at(-1)] = compile(source, zod, path)
        sources[path] = source
      }
      return true
    },
  }

  // Routine files: each file `host.routines()` returns ({ name, source, doc }) is one function, and it appears as code.routines.<name> with its
  // source readable (zod.source). They are the owner's own files, loaded when the object is made, so they are not asked about like an extension;
  // what they do is still the host's: every call they make goes through zod.capabilities, with the host's approvals.
  if (host.compile)
    for (const s of host.routines?.() || []) {
      const path = `code.routines.${s.name}`
      // a formatter may put a ';' before the function and one after it: compile wants the one expression
      const fn = compile(s.source.replace(/^;/m, '').replace(/;\s*$/, ''), zod, path)
      if (typeof fn === 'function' && s.doc) fn.doc = s.doc
      ;(zod.code.routines ??= {})[s.name] = fn
      routineFiles[path] = s.source // not in `sources`: those are saved, and a routine comes back from its file, not from the saved state
    }

  // Enforce the boundary: the core cannot be replaced, wherever the model tries.
  for (const key of CORE) Object.defineProperty(zod, key, { writable: false, configurable: false })
  Object.freeze(zod.permissions)
  return zod
}
