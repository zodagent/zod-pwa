// Build-time defines for Bun.build, keyed by mode. Dev and prod use the same
// keys so source code can branch on `import.meta.env.*` everywhere.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './paths.js'

function pkgVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
    return pkg.version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}

// Define the entire `import.meta.env` object so it exists in browser bundles.
// `import.meta.env` is undefined in browsers, so code that does
// `const ENV = import.meta.env || {}` would otherwise get `{}` and every
// `ENV.BUILD_VERSION` / `ENV.DEV` / `ENV.BASE_PATH` read would be empty.
// (Per-property `define`s don't help because the source reads them off the
// captured local `ENV`, not the `import.meta.env` expression directly.)
export function envDefines(prod, buildId = '') {
  const basePath = process.env.BASE_PATH || ''
  return {
    'import.meta.env': JSON.stringify({
      PROD: !!prod,
      DEV: !prod,
      MODE: prod ? 'production' : 'development',
      BUILD_VERSION: pkgVersion(),
      BUILD_ID: buildId, // the moment this bundle was built: what the page compares with version.json to know it is stale
      BASE_PATH: basePath,
    }),
  }
}
