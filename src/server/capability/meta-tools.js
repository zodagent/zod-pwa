// ── capability_find and capability_do: reaching what is not in front of the model ─────────────────────────────────────────────────
// Zod keeps a small core of tools in front of the model and the rest one tool_search away. These two are the same idea over the
// capability registry: find says what exists (by words: id, summary, risk and the inputs), do calls one by id with arguments.
// `do` is never more permissive than calling the tool itself: the harness asks about the TARGET with the same chain it would use for
// a direct call (extras.js doApproval), the user's off / ask / allow for that tool is applied here, and the result is the tool's own.
import { defineTool, Type } from '../../engine/define.js'
import { toJsonSchema } from '../../shared/capability/kernel.js'
import { callCapability, GOVERNED, registry } from './bridge.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})

/** A capability by its id (`fs.read`) or by the name the model knows its tool by (`fs_read`). */
// what could be installed to add what was asked for: the connectors part says (it sets this when it starts), so this module reaches into no
// feature. `fn(text) -> [{ name, about, add }]`
let installSource = null
export const setInstallSource = (fn) => {
  installSource = fn
}
// a search that finds this few has probably found the edge of what Zod can do now
const FEW = 3

export const resolveCapability = (id, reg = registry) =>
  reg.get(String(id)) || reg.list().find((c) => c.tool === id || c.id.replace(/\./g, '_') === id)

/** The tool name a capability goes by in the harness's settings, approvals and plugin hooks. */
export const toolNameOf = (cap) => cap.tool || cap.id.replace(/\./g, '_')

export function metaTools(reg = registry) {
  return [
    defineTool({
      name: 'capability_find',
      replay: 'safe',
      description:
        'Find what Zod can do by words. Returns ids, summaries, risks (read, draft, write, exec, external, destroy), inputs, and connectors that could add a missing ability. Use capability_do to call the result; search here before saying Zod cannot do something.',
      parameters: Type.Object({ text: Type.String(), limit: Type.Optional(Type.Number()) }),
      async execute({ text: q, limit }) {
        const found = reg.find(q, Math.min(Math.max(Number(limit) || 8, 1), 20))
        const capabilities = found.map((c) => ({
          id: c.id,
          tool: toolNameOf(c),
          summary: c.summary,
          risk: c.risk,
          input: toJsonSchema(c.input),
        }))
        // little found: say what could be installed to add it (connector_add_server, which the person allows), instead of stopping at "no"
        let installable = []
        if (capabilities.length < FEW && installSource) {
          try {
            installable = installSource(q) || []
          } catch {
            /* the catalog is not available: nothing to offer */
          }
        }
        return text({
          capabilities,
          ...(installable.length
            ? {
                installable,
                note: 'Not installed. Use connector_add_server with the add fields (the person is asked); then its tools appear in capability_find and zod.*.',
              }
            : {}),
        })
      },
    }),
    {
      ...defineTool({
        name: 'capability_do',
        description:
          'Call a capability from capability_find by id. It asks exactly when a direct call would; tools turned off stay off.',
        parameters: Type.Object({ id: Type.String(), args: Type.Optional(Type.Any()) }),
        async execute({ id, args }, /** @type {any} */ api, /** @type {any} */ context) {
          const cap = resolveCapability(id, reg)
          if (!cap || toolNameOf(cap).startsWith('capability_'))
            return text({ error: `no capability "${id}": use capability_find to see what exists` }, true)
          const r = await callCapability(cap, args && typeof args === 'object' ? args : {}, {
            name: 'capability_do',
            api,
            context,
            reg,
            ctx: { reason: 'capability_do' },
          })
          if (r.value && typeof r.value === 'object' && 'output' in r.value) return r.value
          return r.ok ? text(r.value ?? { done: true }) : text({ error: r.error }, true)
        },
      }),
      [GOVERNED]: true, // the target capability, not this router, owns the effect
    },
  ]
}
