import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { bunExe } from '../desktop/bun-path.js'

const MB = 1024 * 1024
export const SCRIPT_MEMORY_MB = 96
const decoder = new TextDecoder()

function rssOf(pid) {
  if (process.platform === 'linux') {
    try {
      const status = readFileSync(`/proc/${pid}/status`, 'utf8')
      const match = status.match(/^VmRSS:\s+(\d+)\s+kB$/m)
      return match ? Number(match[1]) * 1024 : null
    } catch {
      return null
    }
  }
  const args =
    process.platform === 'darwin'
      ? ['ps', '-o', 'rss=', '-p', String(pid)]
      : process.platform === 'win32'
        ? ['tasklist', '/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']
        : null
  if (!args) return null
  try {
    const result = Bun.spawnSync(args, { stdout: 'pipe', stderr: 'ignore' })
    if (result.exitCode !== 0) return null
    const text = result.stdout.toString().trim()
    const value = process.platform === 'win32' ? text.split(',').at(-1) : text
    const bytes = Number(String(value).replace(/[" ,]/g, '')) * (process.platform === 'win32' ? 1 : 1024)
    return Number.isFinite(bytes) && bytes > 0 ? bytes : null
  } catch {
    return null
  }
}

function startScriptProcess({ memoryMb = SCRIPT_MEMORY_MB, messageBytes = 16 * MB, exe = bunExe() } = {}) {
  const child = Bun.spawn(
    [
      exe,
      '--smol',
      '--no-addons',
      '--no-ffi-cc',
      '--no-orphans',
      fileURLToPath(new URL('../capability/script-worker.js', import.meta.url)),
    ],
    {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        LANG: process.env.LANG,
        LC_ALL: process.env.LC_ALL,
      },
    },
  )
  const messageListeners = new Set()
  const errorListeners = new Set()
  let closed = false
  let buffer = ''
  let stderr = ''
  let failure = null
  const emitError = (error) => {
    if (closed || failure) return
    failure = error instanceof Error ? error : new Error(String(error))
    for (const listener of errorListeners) listener(failure)
  }
  const stop = () => {
    if (closed) return
    closed = true
    clearInterval(memoryTimer)
    try {
      child.kill()
    } catch {}
  }
  const terminate = () => {
    stop()
    return child.exited.catch(() => {})
  }
  const memoryTimer = setInterval(() => {
    const rss = rssOf(child.pid)
    if (rss != null && rss > memoryMb * MB) {
      emitError(new Error(`the script exceeded its ${memoryMb} MB memory limit and was stopped`))
      stop()
    }
  }, 20)
  const consume = (text) => {
    if (closed) return
    buffer += text
    if (Buffer.byteLength(buffer) > messageBytes) {
      emitError(new Error(`the script sent more than ${Math.round(messageBytes / MB)} MB in one message`))
      stop()
      return
    }
    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      newline = buffer.indexOf('\n')
      if (!line) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        emitError(new Error('sandbox sent an invalid message'))
        stop()
        return
      }
      for (const listener of messageListeners) listener(message)
    }
  }
  const pump = async (stream, onChunk) => {
    const reader = stream.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        onChunk(decoder.decode(value, { stream: true }))
      }
      const rest = decoder.decode()
      if (rest) onChunk(rest)
    } catch (error) {
      emitError(error)
    }
  }
  void pump(child.stdout, consume)
  void pump(child.stderr, (text) => {
    if (stderr.length < 8192) stderr = (stderr + text).slice(-8192)
  })
  child.exited
    .then((code) => {
      if (!closed) emitError(new Error(`sandbox exited (${code})${stderr.trim() ? `: ${stderr.trim()}` : ''}`))
      stop()
    })
    .catch((error) => {
      emitError(error)
      stop()
    })
  return {
    postMessage(message) {
      if (closed) return
      try {
        child.stdin.write(`${JSON.stringify(message)}\n`)
        Promise.resolve(child.stdin.flush()).catch((error) => emitError(error))
      } catch (error) {
        emitError(error)
      }
    },
    on(event, listener) {
      if (event === 'message') messageListeners.add(listener)
      if (event === 'error') errorListeners.add(listener)
    },
    terminate,
  }
}

export function startScriptWorker({ memoryMb = SCRIPT_MEMORY_MB } = {}) {
  return new Worker(new URL('../capability/script-worker.js', import.meta.url), {
    type: 'module',
    resourceLimits: { maxOldGenerationSizeMb: memoryMb },
  })
}

export const startScriptExecutor = (options) =>
  typeof Bun === 'undefined' ? startScriptWorker(options) : startScriptProcess(options)
