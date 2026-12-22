// ── What could be installed, when what is installed does not do the job ──────────────────────────────────────────────────────────
// `capability_find` (capability/meta-tools.js) says what Zod can do now. When that is little, it also says which connector from the
// built-in catalog would add what was asked for, in the words the agent needs to add it with connector_add_server (which is always the
// person's Allow, and starts untrusted). It reads only the catalog on this computer: no network, so it is instant and works offline.
import { catalogState } from './catalog.js'
import { everything } from './connector-registry.js'

const words = (s) =>
  String(s || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2)

/** Up to `limit` catalog connectors the person does not have, best match first: [{ name, about, add }]. */
export function suggestConnectors(text, limit = 3) {
  const q = new Set(words(text))
  if (!q.size) return []
  let have = []
  try {
    have = everything().map((c) => ({ url: c.url, command: c.command, args: c.args, name: c.name }))
  } catch {
    /* none connected yet */
  }
  const rows = catalogState(have).mcp || []
  return rows
    .filter((e) => !e.added && !e.registry)
    .map((e) => ({ e, hit: words(`${e.name} ${e.desc} ${e.cat}`).filter((w) => q.has(w)).length }))
    .filter((x) => x.hit > 0)
    .sort((a, b) => b.hit - a.hit)
    .slice(0, limit)
    .map(({ e }) => ({
      name: e.name,
      about: String(e.desc || '').slice(0, 140),
      add: e.url
        ? { name: e.name, url: e.url }
        : {
            name: e.name,
            command: e.command,
            args: String(e.args || '')
              .split(' ')
              .filter(Boolean),
          },
    }))
}
