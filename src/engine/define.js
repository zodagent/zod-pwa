// ── What a tool, a task and a schema are, in Zod's own words ─────────────────────────────────────────────────────────
// A tool is a plain object { name, description, parameters (JSON Schema), replay: 'safe'|'unsafe', execute(args, api, context) }.
// A task is { definition: { name, initial(), phases, abort } } (tasks.js runs it). `Type` builds the JSON Schema of a tool's parameters.
const OPTIONAL = Symbol('optional')
const withOpts = (base, opts) => ({ ...base, ...(opts || {}) })

export const defineTool = (tool) => tool
export const defineTask = (definition) => ({ definition })

export const Type = {
  String: (o) => withOpts({ type: 'string' }, o),
  Number: (o) => withOpts({ type: 'number' }, o),
  Boolean: (o) => withOpts({ type: 'boolean' }, o),
  Any: (o) => withOpts({}, o),
  Array: (items, o) => withOpts({ type: 'array', items }, o),
  Union: (list, o) => withOpts({ anyOf: list }, o),
  Record: (_key, value, o) => withOpts({ type: 'object', additionalProperties: value }, o),
  Unsafe: (schema) => schema,
  Optional: (schema) => ({ ...schema, [OPTIONAL]: true }),
  Object: (props = {}, o) => {
    const required = Object.keys(props).filter((k) => !props[k][OPTIONAL])
    return withOpts({ type: 'object', properties: props, ...(required.length ? { required } : {}) }, o)
  },
}
