// ── Reading a shell command and its output without running it ────────────────────────────────────────────────────────────────────
// isReadOnlyCommand(command): true only when the command provably changes nothing, so the agent can look around (ls, git status, cat,
// grep, a version check) without asking each time, while everything else (a build, a test, an install, anything with a redirect, a
// substitution or a background job) still asks. It is deliberately strict: when in doubt it says false and the person is asked.
// shapeOutput(text): terminal output with colour codes removed, and when it is long the START and the END are kept (the end of a build or
// a test run is where the failure is), never just the beginning.

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g
export const stripAnsi = (s) =>
  String(s ?? '')
    .replace(ANSI, '')
    .replace(/\r(?!\n)/g, '\n')

export function shapeOutput(text, max = 30000) {
  const s = stripAnsi(text)
  if (s.length <= max) return { output: s, truncated: false }
  const head = Math.floor(max * 0.3),
    tail = max - head
  return {
    output: `${s.slice(0, head)}\n… ${s.length - max} characters left out of the middle …\n${s.slice(-tail)}`,
    truncated: true,
  }
}

const SAFE = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'pwd',
  'echo',
  'printf',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'find',
  'stat',
  'file',
  'du',
  'df',
  'which',
  'type',
  'whoami',
  'date',
  'uname',
  'printenv',
  'tree',
  'sort',
  'uniq',
  'diff',
  'cmp',
  'basename',
  'dirname',
  'realpath',
  'readlink',
  'id',
  'hostname',
  'uptime',
  'nl',
  'tr',
  'cut',
  'column',
  'jq',
  'true',
  'false',
  'test',
  '[',
  'ps',
  'lsof',
  'ss',
  'free',
])
const GIT_SAFE = new Set([
  'status',
  'diff',
  'log',
  'show',
  'blame',
  'ls-files',
  'ls-tree',
  'rev-parse',
  'describe',
  'shortlog',
  'grep',
  'cat-file',
  'diff-tree',
  'merge-base',
  'reflog',
  'whatchanged',
  'count-objects',
  'name-rev',
  'rev-list',
  'show-ref',
  'for-each-ref',
  'ls-remote',
])
const PKG = new Set(['npm', 'pnpm', 'yarn', 'bun', 'pip', 'pip3', 'cargo', 'go'])
const PKG_SAFE = new Set([
  'ls',
  'list',
  'view',
  'info',
  'outdated',
  'why',
  'show',
  'search',
  'tree',
  'version',
  'env',
  'pwd',
  'root',
  'bin',
])
const TOOLCHAIN = new Set([
  'node',
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'python',
  'python3',
  'pip',
  'pip3',
  'git',
  'go',
  'cargo',
  'rustc',
  'java',
  'javac',
  'deno',
  'tsc',
  'ruby',
  'php',
  'make',
  'gcc',
  'g++',
  'clang',
  'docker',
  'kubectl',
  'gh',
])
const VERSION = new Set(['--version', '-v', '-V', 'version'])

// quoted text is data, not syntax: blank it out before looking for operators, but keep the raw text to catch substitutions inside quotes
const blank = (s) => s.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""')

export function isReadOnlyCommand(command) {
  const raw = String(command ?? '').trim()
  if (!raw || raw.length > 2000) return false
  if (/`|\$\(|<\(|>\(/.test(raw)) return false // a substitution runs something else
  const plain = blank(raw)
  if (/(^|[^&|])&(?!&)/.test(plain.replace(/2>&1/g, ''))) return false // a background job
  const noRedir = plain.replace(/\d?>\s*\/dev\/null/g, '').replace(/2>&1/g, '')
  if (/>/.test(noRedir)) return false // writes a file
  const segments = noRedir
    .split(/&&|\|\||;|\n|\|/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!segments.length) return false
  return segments.every(segmentSafe)
}

function segmentSafe(seg) {
  const t = seg.split(/\s+/)
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) return false // an environment prefix can change what runs
  const cmd = t[0].replace(/^.*\//, '')
  const rest = t.slice(1)
  if (TOOLCHAIN.has(cmd) && rest.length === 1 && VERSION.has(rest[0])) return true
  if (cmd === 'git') {
    const args = rest.filter((a) => !/^-[cC]$/.test(a)) // -C <dir> / -c k=v do not change what the subcommand does, but keep it simple:
    if (rest.some((a) => /^(-c|--exec-path|--git-dir|--work-tree)/.test(a))) return false
    const sub = args.find((a) => !a.startsWith('-'))
    if (!sub) return false
    if (GIT_SAFE.has(sub)) return !args.some((a) => /^--(output|ext-diff|open-files-in-pager)/.test(a))
    const after = args.slice(args.indexOf(sub) + 1)
    if (sub === 'branch')
      return after.every(
        (a) =>
          /^(-a|-r|-v|-vv|--list|--show-current|--all|--remotes|--contains|--merged|--no-merged)$/.test(a) ||
          (!a.startsWith('-') && false),
      )
    if (sub === 'tag') return after.every((a) => /^(-l|--list|-n\d*|--contains|--merged|--sort=.*)$/.test(a))
    if (sub === 'remote')
      return (
        after.length === 0 ||
        after.every((a) => /^(-v|--verbose|show|get-url)$/.test(a) || after[0] === 'show' || after[0] === 'get-url')
      )
    if (sub === 'stash') return after[0] === 'list' || after[0] === 'show'
    if (sub === 'config') return after.some((a) => /^(--get|--get-all|--list|-l)$/.test(a))
    return false
  }
  if (PKG.has(cmd)) {
    const sub = rest.find((a) => !a.startsWith('-'))
    return !!sub && PKG_SAFE.has(sub) && !rest.some((a) => /^--(save|global|force|fix|write)/.test(a))
  }
  if (!SAFE.has(cmd)) return false
  if (cmd === 'find') return !rest.some((a) => /^-(exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls)$/.test(a))
  if (cmd === 'sort') return !rest.some((a) => /^(-o|--output)/.test(a))
  if (cmd === 'tree') return !rest.some((a) => /^-o$/.test(a))
  if (cmd === 'ps' || cmd === 'ss' || cmd === 'lsof' || cmd === 'free') return true
  if (cmd === 'jq') return !rest.some((a) => /^(--arg-file|-f|--from-file)/.test(a))
  if (cmd === 'diff' || cmd === 'cmp') return true
  return true
}

// URLs a dev server prints when it is ready ("http://localhost:3000"), for the agent to open or test
export function urlsIn(text) {
  return [
    ...new Set(
      [
        ...stripAnsi(text).matchAll(
          /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|[\w.-]+\.local)(?::\d+)?[^\s)'"<>]*/gi,
        ),
      ].map((m) => m[0].replace(/[.,;]+$/, '').replace('0.0.0.0', 'localhost')),
    ),
  ].slice(0, 5)
}
