import { secretPath, statePath } from '../core/data-root.js'
import { fileName, listFiles, readJson, removeFile, writeJson } from '../core/files.js'

// One file per server in <data>/state/connectors/<id>.json. What a server is given to sign in with (its env and its headers) is a credential:
// it is one file in <data>/private/connectors/<id>.json, which a backup never takes and a restore never touches.
const configFile = (id) => statePath('connectors', `${fileName(id)}.json`)
const credentialFile = (id) => secretPath('connectors', `${fileName(id)}.json`)
export function listConfigs() {
  return listFiles(statePath('connectors'))
    .filter((n) => n.endsWith('.json'))
    .map((n) => readJson(statePath('connectors', n), null))
    .filter((c) => c && typeof c.id === 'string')
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(({ order: _order, ...c }) => ({ ...c, ...readJson(credentialFile(c.id), {}) }))
}
export function saveConfigs(list) {
  const keep = new Set(list.map((c) => fileName(c.id)))
  for (const dir of [statePath('connectors'), secretPath('connectors')])
    for (const n of listFiles(dir)) if (!keep.has(n.replace(/\.json$/, ''))) removeFile(`${dir}/${n}`)
  list.forEach(({ env, headers, ...rest }, order) => {
    writeJson(configFile(rest.id), { ...rest, order })
    if (Object.keys(env || {}).length || Object.keys(headers || {}).length)
      writeJson(credentialFile(rest.id), { env, headers }, 0o600)
    else removeFile(credentialFile(rest.id))
  })
}
