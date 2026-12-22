// Zod Agent — the public builds repo (zodagent/zod-releases).
//
// Source lives in the private repo (zodagent/zodagent); builds are published to this public repo, so reading them needs
// no token. The installed app updates itself through Electrobun's Updater (see updater.js); this module only reads
// the small version.json manifest, which shows the latest published version number.
//
// ZOD_UPDATE_BASE overrides the base URL (tests, staging).

const RELEASES_REPO = 'zodagent/zod-releases'

export function baseUrl() {
  const fromEnv = process.env.ZOD_UPDATE_BASE
  return (fromEnv?.trim() || `https://github.com/${RELEASES_REPO}/releases/latest/download`).replace(/\/+$/, '')
}

/** version.json of the latest release: { version, build }. */
export async function fetchManifest({ timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    // the throwaway query keeps GitHub's CDN from serving a cached "latest" redirect right after a release
    const res = await fetch(`${baseUrl()}/version.json?_=${Date.now()}`, {
      redirect: 'follow',
      cache: 'no-store',
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`version.json: HTTP ${res.status}`)
    const m = JSON.parse(await res.text())
    if (!m || typeof m.version !== 'string') throw new Error('version.json has no version')
    return m
  } finally {
    clearTimeout(timer)
  }
}
