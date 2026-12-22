// "Update now" for the web app. The page is a static site, so an update is a newer build on the same address: version.json (written at build time,
// never cached) says which build is live. The sidebar's update row shows this status and installs on a click; nothing here runs unless asked.

export function createUpdater({
  fetchImpl = (url, init = undefined) => fetch(url, init),
  running,
  versionUrl = 'version.json',
  apply = async () => {},
}) {
  let latest = null
  let state = 'idle'
  let error = null

  async function check() {
    state = 'checking'
    try {
      const sep = versionUrl.includes('?') ? '&' : '?'
      const r = await fetchImpl(`${versionUrl}${sep}t=${Date.now()}`, { cache: 'no-store' })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      latest = await r.json()
      error = null
      state = latest?.build && latest.build !== running.build ? 'available' : 'idle'
    } catch (e) {
      error = 'Could not reach the update server.'
      state = 'idle'
      void e
    }
    return status()
  }

  function status() {
    return {
      state,
      info:
        state === 'available'
          ? {
              version: latest.version,
              notes: 'A newer version is ready. Press to update; your chats stay as they are.',
            }
          : null,
      progress: 0,
      error,
      current: running.version,
    }
  }

  return {
    status,
    check,
    available: () => state === 'available',
    async apply() {
      await apply()
      return { ok: true }
    },
  }
}
