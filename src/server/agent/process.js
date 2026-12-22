import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { once } from '../core/once.js'

const MAX_BUF = 200000
// the background processes, by task number
const registry = once(() => new Map())
export const processes = {
  get: (id) => registry().get(id),
  set: (id, entry) => registry().set(id, entry),
  delete: (id) => registry().delete(id),
  has: (id) => registry().has(id),
  values: () => registry().values(),
}

export const processCwd = (cwd) => resolve(cwd ? String(cwd).replace(/^~(?=\/|$)/, homedir()) : homedir())
export const processEnv = (extra) => {
  const out = {}
  for (const [key, value] of Object.entries(extra || {}))
    if (/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) && (typeof value === 'string' || typeof value === 'number'))
      out[key] = String(value).slice(0, 4000)
  return out
}

export const processStamp = (pid) => {
  if (!pid) return null
  try {
    if (process.platform === 'linux') {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
      return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] || null
    }
    if (process.platform === 'darwin') {
      const result = Bun.spawnSync(['ps', '-o', 'lstart=', '-p', String(pid)], { stdout: 'pipe', stderr: 'ignore' })
      return result.exitCode === 0 ? result.stdout.toString().trim() || null : null
    }
  } catch {}
  return null
}

const signalProcess = (pid, pgid, signal) => {
  if (!pid) return false
  try {
    if (process.platform !== 'win32' && pgid) process.kill(-pgid, signal)
    else process.kill(pid, signal)
    return true
  } catch {
    try {
      process.kill(pid, signal)
      return true
    } catch {
      return false
    }
  }
}

export const terminateProcess = (entry) => {
  if (!entry || entry.code !== undefined) return
  signalProcess(entry.child.pid, entry.pgid, 'SIGTERM')
  const timer = setTimeout(() => {
    if (entry.code === undefined) signalProcess(entry.child.pid, entry.pgid, 'SIGKILL')
  }, 3000)
  timer.unref?.()
}

export const beginProcess = (id, plan) => {
  const child = spawn(plan.bin, plan.args, {
    cwd: plan.cwd,
    env: { ...process.env, ...plan.env },
    detached: plan.detached,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let finish
  const closed = new Promise((resolve) => (finish = resolve))
  const entry = {
    child,
    pgid: plan.detached ? child.pid : null,
    buf: '',
    code: undefined,
    startedAt: Date.now(),
    closed,
    finish,
  }
  const add = (chunk) => {
    entry.buf += chunk
    if (entry.buf.length > MAX_BUF) entry.buf = `…(earlier output dropped)\n${entry.buf.slice(-MAX_BUF / 2)}`
  }
  child.stdout.on('data', add)
  child.stderr.on('data', add)
  child.on('close', (code) => {
    entry.code = code ?? -1
    entry.endedAt = Date.now()
    finish()
  })
  child.on('error', (error) => {
    add(`\n${error.message}`)
    entry.code = -1
    entry.endedAt = Date.now()
    finish()
  })
  if (plan.stdin != null) {
    try {
      child.stdin.write(String(plan.stdin))
      child.stdin.end()
    } catch {}
  }
  processes.set(id, entry)
  return entry
}

export const killRecordedProcess = async (checkpoint) => {
  const stamp = checkpoint?.pid ? processStamp(checkpoint.pid) : null
  if (!stamp || stamp !== checkpoint.stamp) return
  signalProcess(checkpoint.pid, checkpoint.pgid, 'SIGTERM')
  const deadline = Date.now() + 3000
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    if (processStamp(checkpoint.pid) !== stamp) return
  }
  signalProcess(checkpoint.pid, checkpoint.pgid, 'SIGKILL')
}

process.on('exit', () => {
  for (const entry of registry().values()) signalProcess(entry.child.pid, entry.pgid, 'SIGKILL')
})
