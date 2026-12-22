// ── A routine written in another language: an ordinary program ───────────────────────────────────────────────────────────────────
// routines/<id>.py, .sh or .ts is run with its own runtime, nothing of Zod injected: JSON in on stdin, the answer on stdout (JSON when it parses,
// else text), exit 0 for success, stderr is the error. It runs only the exact file the person approved (routines.js checks), in the routines
// folder, with a clean environment (no keys, no tokens, no Zod variables) and a time limit. `effects:` lines in the file are a description only.
const RUNTIME = { py: 'python3', sh: 'sh', ts: 'bun' }
const LIMIT = 60_000
const clip = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t)

export async function runProgram({ id, ext, dir, input, signal, timeoutMs = LIMIT }) {
  const cmd = RUNTIME[ext]
  if (!cmd) return { ok: false, error: `no runtime is set up for .${ext} programs` }
  const proc = Bun.spawn([cmd, `${dir}/${id}.${ext}`], {
    cwd: dir,
    stdin: new TextEncoder().encode(JSON.stringify(input ?? null)),
    stdout: 'pipe',
    stderr: 'pipe',
    env: { PATH: process.env.PATH || '/usr/bin:/bin', LANG: process.env.LANG || 'C.UTF-8' },
  })
  const stop = () => proc.kill()
  signal?.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, timeoutMs)
  try {
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    if (code !== 0) return { ok: false, error: clip(err.trim() || `exited with code ${code}`, 1500) }
    const text = out.trim()
    try {
      return { ok: true, value: text ? JSON.parse(text) : null }
    } catch {
      return { ok: true, value: clip(text, 4000) }
    }
  } catch (e) {
    return { ok: false, error: String(e?.message || e) }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}
