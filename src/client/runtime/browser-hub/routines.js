// Routines in the web app: each is a file (workspace/routines/<id>.js, "// when — what" and then one function), the same files the Routines screen reads.
// A routine runs on the daemon, which keeps the schedule and runs it when this page is closed, so saving one also hands it to the daemon (a task of
// the same name). Without a paired daemon a routine is kept but cannot run, and says so.
import { parseHeader, ROUTINE_ID, routineBody } from '../../../shared/routine.js'

const NEEDS_DAEMON =
  'Routines run on the Zod daemon. Pair this app with it in Settings > Your browser (zod-daemon open).'

/** What the daemon runs for a routine: the routine's function, with `zod.<group>.<name>(args)` calling the daemon's tools (browser_tabs, fs_read, ...). */
function daemonScript(source) {
  return `import { tool, log } from 'zod-daemon'
const zod = new Proxy({}, { get: (_t, group) => (group === 'call' ? tool : new Proxy({}, { get: (_g, name) => (args = {}) => tool(\`\${String(group)}_\${String(name)}\`, args) })) })
async function __routine(input) {
${routineBody(source)}
}
const __result = await __routine({})
log(typeof __result === 'string' ? __result : JSON.stringify(__result ?? null))
`
}

/** What is wrong with a routine file, or ''. The code is parsed (not run) the way the daemon will wrap it. */
function problemWith(source) {
  if (typeof source !== 'string' || !source.trim()) return 'the routine is empty'
  if (source.length > 20000) return 'the routine is longer than 20,000 characters'
  const head = parseHeader(source)
  if (head.error) return head.error
  try {
    // compile-only syntax check (allow-listed in check-safety): the daemon runs routines, never this page
    new Function('zod', 'input', routineBody(source)) // compiles it; nothing runs
  } catch (e) {
    return `the routine does not compile: ${String(e?.message || e).slice(0, 160)}`
  }
  return ''
}

export function createRoutines({ files, link }) {
  const path = (id) => `workspace/routines/${id}.js`
  const off = (id) => `workspace/routines/${id}.off`
  const runsPath = (id) => `state/routines/${id}.json`

  async function remember(id, run) {
    let doc = { runs: [] }
    try {
      doc = JSON.parse((await files.read(runsPath(id))) || '{"runs":[]}')
    } catch {}
    doc.runs = [run, ...(Array.isArray(doc.runs) ? doc.runs : [])].slice(0, 30)
    await files.write(runsPath(id), JSON.stringify(doc))
  }

  async function sync(id, source, enabled) {
    const head = parseHeader(source)
    const r = await link.api('POST', '/api/daemon/tasks/save', {
      name: id,
      title: id,
      what: head.what || '',
      script: daemonScript(source),
      schedule: head.schedule,
      enabled,
      replace: true,
    })
    if (!r?.ok) throw new Error(r?.error || 'the daemon did not take the routine')
  }

  async function save(id, source) {
    if (!ROUTINE_ID.test(String(id)))
      return { ok: false, error: 'a routine id is lowercase letters, digits, - and _ (up to 64)' }
    const bad = problemWith(source)
    if (bad) return { ok: false, error: bad }
    await files.write(path(id), source)
    await files.remove(off(id))
    if (!link.paired()) return { ok: true, saved: true, warning: NEEDS_DAEMON }
    try {
      await sync(id, source, true)
      return { ok: true, saved: true, synced: true }
    } catch (e) {
      return { ok: true, saved: true, warning: `Saved here, but the daemon did not take it: ${e.message}` }
    }
  }

  async function run(id) {
    if (!link.paired()) return { ok: false, error: NEEDS_DAEMON }
    const source = await files.read(path(id))
    if (source === null) return { ok: false, error: 'no such routine' }
    try {
      await sync(id, source, !(await files.read(off(id))))
      const started = new Date().toISOString()
      const r = await link.api('POST', '/api/daemon/tasks/run', { name: id })
      const ok = r?.status === 'ok'
      const result = String(r?.output || r?.note || '').trim()
      await remember(id, {
        id: `r${Date.now()}`,
        startedAt: started,
        finishedAt: new Date().toISOString(),
        status: ok ? 'ok' : 'error',
        result,
      })
      return { ok, result, ...(ok ? {} : { error: r?.note || r?.status || 'the routine failed' }) }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }

  async function toggle(id) {
    const wasOff = (await files.read(off(id))) !== null
    if (wasOff) await files.remove(off(id))
    else await files.write(off(id), '')
    if (link.paired()) await link.api('POST', '/api/daemon/tasks/set', { name: id, enabled: wasOff }).catch(() => {})
    return { ok: true, enabled: wasOff }
  }

  async function remove(id) {
    await files.remove(path(id))
    await files.remove(off(id))
    await files.remove(runsPath(id))
    if (link.paired()) await link.api('POST', '/api/daemon/tasks/remove', { name: id }).catch(() => {})
    return { ok: true }
  }

  async function list() {
    const out = []
    for (const e of await files.list('workspace/routines')) {
      if (!e.name.endsWith('.js')) continue
      const id = e.name.slice(0, -3)
      const head = parseHeader((await files.read(path(id))) || '')
      const lastRun = (JSON.parse((await files.read(runsPath(id))) || '{"runs":[]}').runs || [])[0]
      out.push({
        id,
        when: head.when || '',
        what: head.what || '',
        on: (await files.read(off(id))) === null,
        last: lastRun ? `${lastRun.status} ${lastRun.startedAt}` : 'never run',
      })
    }
    return out
  }

  /** Runs that happened on the daemon while this page was closed, brought in so the Routines screen shows them. */
  async function pullRuns() {
    if (!link.paired()) return
    for (const e of await files.list('workspace/routines')) {
      if (!e.name.endsWith('.js')) continue
      const id = e.name.slice(0, -3)
      try {
        const r = await link.api('GET', `/api/daemon/tasks/log?name=${encodeURIComponent(id)}`)
        if (!r?.ok) continue
        const doc = JSON.parse((await files.read(runsPath(id))) || '{"runs":[]}')
        const known = new Set((doc.runs || []).map((x) => x.startedAt))
        const fresh = (r.runs || [])
          .filter((x) => x.trigger === 'schedule' && x.status !== 'skipped' && !known.has(x.started))
          .map((x, i, all) => ({
            id: `d${Date.parse(x.started)}`,
            startedAt: x.started,
            finishedAt: new Date(Date.parse(x.started) + (x.ms || 0)).toISOString(),
            status: x.status === 'ok' ? 'ok' : 'error',
            result:
              i === all.length - 1
                ? String(r.last || '')
                    .split('\n')
                    .slice(1)
                    .join('\n')
                    .trim()
                    .slice(0, 4000)
                : String(x.note || ''),
          }))
        if (fresh.length) {
          doc.runs = [...fresh.reverse(), ...(doc.runs || [])].slice(0, 30)
          await files.write(runsPath(id), JSON.stringify(doc))
        }
      } catch {
        /* the daemon is away: what is kept stays */
      }
    }
  }

  /** POST /api/schedules/op: run | toggle | remove | save. */
  async function op(name, ref, extra = {}) {
    const id = String(ref || '')
    if (name === 'run') return run(id)
    if (name === 'toggle') return toggle(id)
    if (name === 'remove') return remove(id)
    if (name === 'save') return save(id, String(extra.source || ''))
    return { ok: false, error: `unknown operation ${name}` }
  }

  const toolRun = async (args) => {
    const r = await run(String(args.id || ''))
    return [r.ok, r.ok ? ('result' in r && r.result) || '(it finished and returned nothing)' : r.error]
  }
  const toolSave = async (args) => {
    const source = `// ${String(args.when || '').trim()} — ${String(args.what || '').trim()}\n${String(args.script || '').trim()}\n`
    const r = await save(String(args.id || ''), source)
    if (!r.ok) return [false, r.error]
    return [
      true,
      `saved ${args.id}${r.synced ? ' and handed to the daemon, which runs it on schedule' : ''}${r.warning ? `. ${r.warning}` : ''}`,
    ]
  }

  /** The three routine tools of the chat (routine_save, routine_list, routine_run): [ok, words for the model]. */
  async function tool(name, args) {
    if (name === 'routine_list') return [true, JSON.stringify(await list())]
    if (name === 'routine_toggle' || name === 'routine_remove') {
      const id = String(args.id || '')
      if ((await files.read(path(id))) === null) return [false, `no routine "${id}"`]
      if (name === 'routine_remove') {
        await remove(id)
        return [true, `removed ${id}`]
      }
      const r = await toggle(id)
      return [true, `${id} is now ${r.enabled ? 'on' : 'off'}`]
    }
    return name === 'routine_run' ? toolRun(args) : toolSave(args)
  }

  return { save, run, list, op, pullRuns, tool }
}
