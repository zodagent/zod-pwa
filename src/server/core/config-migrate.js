// ── Moving credentials out of the data folder ────────────────────────────────────────────────────────────────────────────────────
// <data>/private/ held three kinds of thing. This copies them to the private config folder (core/data-root.js), where they cannot be opened
// by a program or an AI agent that is given the data folder:
//   keys, tokens, connector credentials   ->  <config>/secrets/
//   run authority and routine approvals    ->  <config>/decisions/
//   README.md                              ->  stays (it is not private)
// It never deletes a source before its copy is verified, keeps a full copy of the original in <config>/.migration/original/, and can be cut off at
// any point and run again: until the marker <config>/.migrated is written the app keeps reading the old folder, after it the new one.
// rollback() removes the marker and the copies; finish() (a separate, explicit act) empties the old folder once everything is verified.
// Nothing here prints or returns a secret: results are counts and paths.
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { MIGRATED } from './data-root.js'

const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const within = (child, parent) => child === parent || child.startsWith(parent + sep)

/** The folder to migrate: the environment, with its config folder. */
export function unitsOf(envRoot, cfgRoot) {
  const env = resolve(envRoot)
  const cfg = resolve(cfgRoot)
  const units = [{ unit: 'main', src: join(env, 'private'), cfg }]
  return units.map((u) => ({ ...u, env }))
}

/** Where a file of private/ goes: decisions are the person's recorded permissions, everything else is a secret. */
export const destOf = (cfg, rel) =>
  /^(run-authority|approvals)[\\/]/.test(rel) ? join(cfg, 'decisions', rel) : join(cfg, 'secrets', rel)

const SAFE = /^(?!.*(?:^|\/)\.\.(?:\/|$))(?!\/)[^\0]+$/
const safeRel = (rel) => {
  if (!SAFE.test(rel) || rel.includes('\\')) throw new Error(`refusing an unsafe path: ${rel}`)
  return rel
}

function filesIn(dir) {
  const out = []
  if (existsSync(dir) && lstatSync(dir).isSymbolicLink()) throw new Error(`${dir} is a link: refusing to follow it`)
  const walk = (d, base) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const rel = base ? `${base}/${e.name}` : e.name
      if (e.isSymbolicLink()) throw new Error(`${rel} in private/ is a link: refusing to follow it`)
      if (e.isDirectory()) walk(join(d, e.name), rel)
      else out.push(safeRel(rel))
    }
  }
  if (existsSync(dir)) walk(dir, '')
  return out.filter((r) => r !== 'README.md' && !r.endsWith('.tmp'))
}

function symlinksUnder(dir, skip = new Set(['node_modules', '.git'])) {
  const out = []
  const walk = (d) => {
    let es
    try {
      es = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of es) {
      const p = join(d, e.name)
      if (e.isSymbolicLink()) out.push(p)
      else if (e.isDirectory() && !skip.has(e.name)) walk(p)
    }
  }
  walk(dir)
  return out
}

/** Read-only checks. Returns { ok, problems: string[], units: [{ unit, files }] }; changes nothing. */
export function preflight(units) {
  const problems = []
  const report = []
  for (const u of units) {
    if (!existsSync(u.env)) {
      problems.push(`${u.unit}: the data folder ${u.env} does not exist`)
      continue
    }
    const env = realpathSafe(u.env)
    const cfg = resolve(u.cfg)
    const cfgReal = realpathSafe(cfg)
    if (within(cfgReal, env)) problems.push(`${u.unit}: the config folder ${cfg} is inside the data folder`)
    if (within(env, cfgReal)) problems.push(`${u.unit}: the data folder is inside the config folder`)
    // a link inside the data folder that leads into the config folder would hand it to anything that follows the link
    for (const link of symlinksUnder(u.env)) {
      const target = realpathSafe(link)
      if (within(target, cfgReal)) problems.push(`${u.unit}: ${link} is a link into the config folder`)
    }
    let rels = []
    try {
      rels = filesIn(u.src)
    } catch (e) {
      problems.push(`${u.unit}: ${e.message}`)
    }
    // a destination that already holds something different is never overwritten: it could be a newer credential
    if (!existsSync(join(u.cfg, MIGRATED)))
      for (const rel of rels) {
        const to = destOf(u.cfg, rel)
        if (existsSync(to) && sha(to) !== sha(join(u.src, rel))) {
          const snap = readState(u)
          if (!snap || snap.manifest?.[rel] !== sha(to))
            problems.push(`${u.unit}: ${to} already exists and differs from ${rel}`)
        }
      }
    if (existsSync(u.cfg) && lstatSync(u.cfg).isSymbolicLink()) problems.push(`${u.unit}: the config folder is a link`)
    if (existsSync(u.cfg) && (statSync(u.cfg).mode & 0o077) !== 0 && process.platform !== 'win32')
      problems.push(`${u.unit}: the config folder ${u.cfg} is readable by others (chmod 700 it first)`)
    report.push({ unit: u.unit, files: rels.length, migrated: existsSync(join(u.cfg, MIGRATED)) })
  }
  return { ok: problems.length === 0, problems, units: report }
}

function realpathSafe(p) {
  try {
    return realpathSync(p)
  } catch {
    // a folder that does not exist yet: resolve its nearest existing parent
    const up = dirname(resolve(p))
    return up === resolve(p) ? resolve(p) : join(realpathSafe(up), resolve(p).slice(up.length + 1))
  }
}

const stateFile = (u) => join(u.cfg, '.migration', 'state.json')
const readState = (u) => {
  try {
    return JSON.parse(readFileSync(stateFile(u), 'utf8'))
  } catch {
    return null
  }
}
const writeState = (u, s) => writeSecret(stateFile(u), JSON.stringify(s))

function writeSecret(path, text) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, text, { mode: 0o600 })
  renameSync(tmp, path)
}

function copySecret(from, to) {
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
  const tmp = `${to}.${process.pid}.tmp`
  copyFileSync(from, tmp)
  chmodSync(tmp, 0o600)
  renameSync(tmp, to)
}

/**
 * Copy one unit. `hook(label)` is called before every step (a test throws from it to cut the run off). Safe to run again after a cut.
 * Order: private config folder -> original snapshot with hashes -> each file copied and verified -> the marker, last.
 */
export function migrateUnit(u, hook = () => {}) {
  const rels = filesIn(u.src)
  mkdirSync(u.cfg, { recursive: true, mode: 0o700 })
  hook('start')
  for (const d of ['secrets', 'decisions', '.migration']) dropTemps(join(u.cfg, d))
  const orig = join(u.cfg, '.migration', 'original')
  let st = readState(u)
  if (!st?.snapshot) {
    const manifest = {}
    for (const rel of rels) {
      hook(`snapshot ${rel}`)
      copySecret(join(u.src, rel), join(orig, rel))
      manifest[rel] = sha(join(u.src, rel))
      if (sha(join(orig, rel)) !== manifest[rel]) throw new Error(`${rel} changed while it was being copied: run again`)
    }
    st = { snapshot: true, manifest, at: Date.now() }
    hook('snapshot done')
    writeState(u, st)
  }
  for (const rel of Object.keys(st.manifest)) {
    safeRel(rel)
    const to = destOf(u.cfg, rel)
    if (existsSync(to) && sha(to) === st.manifest[rel]) continue
    if (existsSync(to)) throw new Error(`${to} already exists and differs: not overwritten`)
    hook(`copy ${rel}`)
    copySecret(join(orig, rel), to)
    if (sha(to) !== st.manifest[rel]) throw new Error(`the copy of ${rel} does not match the original`)
  }
  hook('marker')
  // a credential changed while this ran (the app was in use): the snapshot is stale, so start over rather than lose the newer value
  for (const rel of Object.keys(st.manifest))
    if (!existsSync(join(u.src, rel)) || sha(join(u.src, rel)) !== st.manifest[rel]) {
      discardStale(u, st)
      throw new Error(`${rel} changed during the migration: nothing was switched, run again`)
    }
  for (const rel of filesIn(u.src))
    if (!(rel in st.manifest)) {
      discardStale(u, st)
      throw new Error(`${rel} appeared during the migration: run again`)
    }
  writeSecret(join(u.cfg, MIGRATED), JSON.stringify({ at: Date.now(), files: Object.keys(st.manifest).length }))
  return { files: Object.keys(st.manifest).length }
}

/**
 * Back to the old configuration. Nothing newer is ever overwritten or lost:
 *  - a copy in the config folder that changed since the snapshot (a rotated key) is moved back to private/, the old one is kept in
 *    <config>/.migration/conflicts/, and it is reported;
 *  - a credential created in the config folder after the migration is moved back to private/ the same way;
 *  - a file in private/ that differs from the snapshot is left as it is (it is newer or edited) and reported;
 *  - a file missing from private/ is restored from the snapshot.
 * Returns { restored, movedBack, conflicts }; every conflict names a path, never a value.
 */
export function rollbackUnit(u) {
  const st = readState(u)
  rmSync(join(u.cfg, MIGRATED), { force: true })
  const report = { restored: 0, movedBack: [], conflicts: [] }
  if (!st) return report
  const aside = (rel, from) => copySecret(from, join(u.cfg, '.migration', 'conflicts', `${Date.now()}`, rel))
  for (const rel of Object.keys(st.manifest)) {
    safeRel(rel)
    const to = destOf(u.cfg, rel)
    const src = join(u.src, rel)
    const hasTo = existsSync(to)
    const newerInConfig = hasTo && sha(to) !== st.manifest[rel]
    if (newerInConfig) {
      if (existsSync(src) && sha(src) !== st.manifest[rel]) {
        report.conflicts.push(`${rel}: both private/ and the config folder changed since the snapshot; both kept`)
        aside(rel, to)
      } else {
        if (existsSync(src)) aside(rel, src)
        copySecret(to, src)
        report.movedBack.push(rel)
      }
    } else if (!existsSync(src)) {
      copySecret(join(u.cfg, '.migration', 'original', rel), src)
      report.restored++
    } else if (sha(src) !== st.manifest[rel])
      report.conflicts.push(`${rel}: private/ changed since the snapshot; left as it is`)
    if (hasTo) rmSync(to, { force: true })
  }
  // credentials the app created in the config folder after the migration
  for (const dir of ['secrets', 'decisions']) {
    for (const rel of filesIn(join(u.cfg, dir))) {
      const full = join(u.cfg, dir, rel)
      const key = dir === 'decisions' ? rel : rel
      if (st.manifest[key] !== undefined) continue
      const back = join(u.src, key)
      if (!existsSync(back)) {
        copySecret(full, back)
        report.movedBack.push(key)
      } else report.conflicts.push(`${key}: created after the migration and private/ has one too; both kept`)
      aside(key, full)
      rmSync(full, { force: true })
    }
  }
  writeState(u, { ...st, rolledBack: Date.now() })
  return report
}

// the snapshot no longer matches private/: take back only the copies this run made (a file whose hash is the snapshot's), so a run again starts clean
function discardStale(u, st) {
  for (const rel of Object.keys(st.manifest)) {
    const to = destOf(u.cfg, rel)
    if (existsSync(to) && sha(to) === st.manifest[rel]) rmSync(to, { force: true })
  }
  rmSync(join(u.cfg, '.migration', 'original'), { recursive: true, force: true })
  rmSync(stateFile(u), { force: true })
}

function dropTemps(dir) {
  if (!existsSync(dir)) return
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) dropTemps(p)
    else if (e.name.endsWith('.tmp')) rmSync(p, { force: true })
  }
}

/**
 * The separate finishing step: empties the old private/ folder, but only after every copy and the snapshot match their hashes, and only
 * when `confirm` is the word VERIFIED, which a person gives after checking the app works. README.md stays and says where things went.
 */
export function finishUnit(u, { confirm } = {}) {
  if (confirm !== 'VERIFIED') throw new Error('finish needs confirm: "VERIFIED"')
  const st = readState(u)
  if (!st || !existsSync(join(u.cfg, MIGRATED))) throw new Error('this folder has not been migrated')
  for (const rel of Object.keys(st.manifest)) {
    safeRel(rel)
    if (!existsSync(destOf(u.cfg, rel)) || sha(destOf(u.cfg, rel)) !== st.manifest[rel])
      throw new Error(`${rel} does not match: nothing was removed`)
    if (!existsSync(join(u.cfg, '.migration', 'original', rel)))
      throw new Error(`the snapshot of ${rel} is missing: nothing was removed`)
  }
  for (const rel of Object.keys(st.manifest)) rmSync(join(u.src, rel), { force: true })
  for (const d of ['run-authority', 'approvals', 'connectors']) rmSync(join(u.src, d), { recursive: true, force: true })
  writeFileSync(
    join(u.src, 'README.md'),
    '# private\n\nCredentials moved out of the data folder to the private config folder. Nothing is kept here.\n',
  )
  return { removed: Object.keys(st.manifest).length }
}
