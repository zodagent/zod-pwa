/**
 * Enhanced logger with colors and timestamps.
 * Lives in the server process — all app logic (and thus all real logging)
 * happens here; the webview is a dumb renderer that re-exports it.
 */

import { redact } from './redact.js'

const LogLevel = {
  ERROR: 0,
  WARN: 1,
  INFO: 2,
  DEBUG: 3,
  TRACE: 4,
}

const LEVEL_COLORS = {
  ERROR: { bg: '#dc2626', text: '#fef2f2', border: '#b91c1c' },
  WARN: { bg: '#d97706', text: '#fffbeb', border: '#b45309' },
  INFO: { bg: '#2563eb', text: '#eff6ff', border: '#1d4ed8' },
  DEBUG: { bg: '#7c3aed', text: '#f5f3ff', border: '#6d28d9' },
  TRACE: { bg: '#64748b', text: '#f8fafc', border: '#475569' },
}

const ICONS = {
  ERROR: 'x',
  WARN: '!',
  INFO: 'i',
  DEBUG: '*',
  TRACE: '>',
}

function buildStyles() {
  const styles = {
    timestamp:
      'color: #94a3b8; font-size: 10px; font-family: "SF Mono", "Fira Code", "Cascadia Code", monospace; opacity: 0.85;',
    context:
      'color: #a78bfa; font-weight: 600; font-size: 11px; font-family: "SF Mono", "Fira Code", "Cascadia Code", monospace;',
    message: 'color: #e2e8f0; font-size: 12px; font-family: "SF Mono", "Fira Code", "Cascadia Code", monospace;',
    dimMessage: 'color: #94a3b8; font-size: 12px; font-family: "SF Mono", "Fira Code", "Cascadia Code", monospace;',
    reset: 'color: inherit; font-weight: inherit; font-size: inherit; font-family: inherit;',
    separator: 'color: #334155; font-size: 10px; font-family: "SF Mono", "Fira Code", "Cascadia Code", monospace;',
    levels: {},
  }

  for (const [key, { bg, text, border }] of Object.entries(LEVEL_COLORS)) {
    styles.levels[key] =
      `background: ${bg}; color: ${text}; font-weight: 700; font-size: 10px; ` +
      `padding: 1px 8px; border-radius: 4px; border: 1px solid ${border}; ` +
      `text-transform: uppercase; letter-spacing: 0.5px; ` +
      `font-family: "SF Mono", "Fira Code", "Cascadia Code", monospace; ` +
      `text-shadow: 0 1px 1px rgba(0,0,0,0.2); box-shadow: 0 1px 2px rgba(0,0,0,0.15);`
  }

  return styles
}

const STYLES = buildStyles()

// INFO used to be the default everywhere, including production builds. This
// codebase has a lot of verbose per-action info logging left over from
// debugging (every wallpaper/theme mutation logs multiple styled,
// JSON.stringify'd console groups) — fine for a dev run, but it adds up
// to real overhead in the steady state of a running app. Default to WARN;
// call setLogLevel(LogLevel.INFO) (or DEBUG) when actively diagnosing.
//
// The user explicitly wants full visibility into what the app is doing (both
// process's console), so the default is raised to INFO. ZOD_LOG_LEVEL (only
// readable in the Bun process — `process` doesn't exist in the webview bundle)
// overrides it, e.g. `ZOD_LOG_LEVEL=debug bun run dev` for maximum verbosity.
function initialLogLevel() {
  try {
    const raw = (typeof process !== 'undefined' && process.env && process.env.ZOD_LOG_LEVEL) || ''
    const key = raw.trim().toUpperCase()
    if (key && LogLevel[key] !== undefined) return LogLevel[key]
  } catch {}
  return LogLevel.INFO
}

const currentLogLevel = initialLogLevel()

// Optional sink that receives every logged call in addition to the normal
// console output — the client-side bootstrap wires this up (once the hub
// connection is ready) to forward webview logs to the Bun process's terminal,
// since Electrobun's webview console never reaches Bun's stdout on its own.
let remoteSink = null

export function setRemoteSink(fn) {
  remoteSink = typeof fn === 'function' ? fn : null
}

// In-memory ring buffer of recent log lines, independent of console output —
// lets anything in-process (the MCP server's get_logs tool, in particular)
// read back "what just happened" without tailing a file or scraping stdout.
const RING_SIZE = 1000
const ringBuffer = []

function pushRing(level, context, args) {
  ringBuffer.push({ time: Date.now(), level, context, message: formatArgs(args).join(' ') })
  if (ringBuffer.length > RING_SIZE) ringBuffer.shift()
}

function formatTimestamp() {
  const now = new Date()
  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  const s = String(now.getSeconds()).padStart(2, '0')
  const ms = String(now.getMilliseconds()).padStart(3, '0')
  return `${h}:${m}:${s}.${ms}`
}

function getConsoleMethod(level) {
  switch (level) {
    case 'ERROR':
      return 'error'
    case 'WARN':
      return 'warn'
    default:
      return 'log'
  }
}

function formatArgs(args) {
  return args.map((arg) => {
    if (arg instanceof Error) return redact(arg.stack || arg.message)
    if (typeof arg === 'object') {
      try {
        return redact(JSON.stringify(arg, null, 2))
      } catch {
        return redact(String(arg))
      }
    }
    return redact(arg)
  })
}

class Logger {
  #context
  #level
  #groupDepth = 0

  constructor(context) {
    this.#context = context
    this.#level = currentLogLevel
  }

  setLevel(level) {
    this.#level = level
    return this
  }

  get level() {
    return this.#level
  }

  #log(level, levelNum, ...args) {
    if (remoteSink) {
      try {
        remoteSink(level, this.#context, args)
      } catch {}
    }
    pushRing(level, this.#context, args)
    if (this.#level < levelNum) return

    const icon = ICONS[level]
    const method = getConsoleMethod(level)
    const indent = this.#groupDepth > 0 ? '  '.repeat(this.#groupDepth) : ''

    console[method](
      `%c${icon} ${level}%c %c${formatTimestamp()}%c %c❯ ${this.#context}%c %c${indent}─%c`,
      STYLES.levels[level],
      STYLES.reset,
      STYLES.timestamp,
      STYLES.reset,
      STYLES.context,
      STYLES.reset,
      STYLES.separator,
      STYLES.reset,
      ...formatArgs(args),
    )
  }

  error(...args) {
    this.#log('ERROR', LogLevel.ERROR, ...args)
  }

  warn(...args) {
    this.#log('WARN', LogLevel.WARN, ...args)
  }

  info(...args) {
    this.#log('INFO', LogLevel.INFO, ...args)
  }

  debug(...args) {
    this.#log('DEBUG', LogLevel.DEBUG, ...args)
  }

  trace(...args) {
    this.#log('TRACE', LogLevel.TRACE, ...args)
  }

  group(label) {
    console.group(`%c▼ ${label}%c %c[${this.#context}]%c`, STYLES.message, STYLES.reset, STYLES.context, STYLES.reset)
    this.#groupDepth++
    return this
  }

  groupCollapsed(label) {
    console.groupCollapsed(
      `%c> ${label}%c %c[${this.#context}]%c`,
      STYLES.dimMessage,
      STYLES.reset,
      STYLES.context,
      STYLES.reset,
    )
    this.#groupDepth++
    return this
  }

  groupEnd() {
    if (this.#groupDepth > 0) {
      console.groupEnd()
      this.#groupDepth--
    }
    return this
  }

  table(data, columns) {
    if (this.#level < LogLevel.DEBUG) return
    console.table(data, columns)
    return this
  }

  time(label) {
    console.time(`[${this.#context}] ${label}`)
    return this
  }

  timeEnd(label) {
    console.timeEnd(`[${this.#context}] ${label}`)
    return this
  }

  assert(condition, ...args) {
    if (!condition) {
      this.error('Assertion failed:', ...args)
    }
  }

  child(context) {
    const childLogger = new Logger(`${this.#context}:${context}`)
    childLogger.#level = this.#level
    return childLogger
  }
}

const loggerInstances = new Map()

export function createLogger(context) {
  if (loggerInstances.has(context)) {
    return loggerInstances.get(context)
  }
  const logger = new Logger(context)
  loggerInstances.set(context, logger)
  return logger
}
