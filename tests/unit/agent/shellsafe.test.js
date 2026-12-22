import { expect, test } from 'bun:test'
import { isReadOnlyCommand as ro, shapeOutput, stripAnsi, urlsIn } from '../../../src/server/agent/shellsafe.js'

// The agent may look around without asking; anything that could change something still asks. When in doubt: not read-only.
test('read-only commands run without asking', () => {
  for (const c of [
    'ls -la',
    'cat package.json | head -20',
    'git status',
    'git diff --stat',
    'git log --oneline -20',
    'git branch --show-current',
    'git show HEAD~1',
    'grep -rn "TODO" src',
    'find . -name "*.js" -type f',
    'pwd && ls',
    'echo hello',
    'wc -l file.txt',
    'node --version',
    'npm ls --depth=0',
    'cat x 2>/dev/null',
    'ls 2>&1',
    'git stash list',
    'git config --get user.name',
    'git tag -l',
    'ps aux | grep node',
    'sort a.txt | uniq -c',
  ])
    expect(ro(c), c).toBe(true)
})

test('anything that changes something, runs code, or hides what it runs asks', () => {
  for (const c of [
    'rm -rf x',
    'git commit -m x',
    'git push',
    'git checkout main',
    'git branch -D x',
    'git reset --hard',
    'git tag v1',
    'git stash',
    'git config user.name x',
    'npm install',
    'npm test',
    'bun run build',
    'node script.js',
    'python app.py',
    'make',
    'curl http://x',
    'sudo ls',
    'ls > out.txt',
    'echo hi >> a',
    'cat a | tee b',
    'ls $(rm x)',
    'echo `id`',
    'ls & sleep 5',
    'find . -delete',
    'find . -exec rm {} ;',
    'sed -i s/a/b/ f',
    'sort -o out in',
    'FOO=1 ls',
    'cd x && rm y',
    'git -c core.pager=sh log',
    '',
    '   ',
    'cat <(ls)',
    'ls; rm x',
    'ls && rm x',
    'ls | xargs rm',
  ])
    expect(ro(c), c).toBe(false)
})

test('quoted text is data, but a substitution inside quotes still counts', () => {
  expect(ro('grep "a > b" file')).toBe(true)
  expect(ro("grep 'a; rm x' file")).toBe(true)
  expect(ro('echo "$(rm x)"')).toBe(false)
  expect(ro('a'.repeat(3000))).toBe(false)
})

test('output: colour codes go, and a long output keeps its start and its end', () => {
  expect(stripAnsi('\u001b[31mred\u001b[0m ok\r\nline')).toBe('red ok\r\nline')
  const long = `START${'x'.repeat(50000)}FAILED: the real error`
  const r = shapeOutput(long, 1000)
  expect(r.truncated).toBe(true)
  expect(r.output.startsWith('START')).toBe(true)
  expect(r.output.endsWith('FAILED: the real error')).toBe(true)
  expect(r.output.length).toBeLessThan(1200)
  expect(shapeOutput('short').truncated).toBe(false)
})

test("a dev server's ready line gives its address", () => {
  expect(urlsIn('  ➜  Local:   http://localhost:5173/\n  ➜  Network: http://192.168.1.2:5173/')).toEqual([
    'http://localhost:5173/',
  ])
  expect(urlsIn('listening on http://0.0.0.0:3000.')).toEqual(['http://localhost:3000'])
  expect(urlsIn('nothing here')).toEqual([])
})
