import { st } from './appState.js'
import { DATA } from './hitRegions.js'

/* ---------- the long demo conversation (every kind of agent message) ---------- */
{
  const t0 = Date.now(),
    tail = DATA.chat.c0.pop()
  Object.assign(DATA, {
    bsDefault: {
      ap1: 'approved',
      'ap1:ts': t0 - 7200000,
      ch1: 'done',
      'ch1:sel': ['tests', 'lint'],
      'ch1:ts': t0 - 7000000,
      tc1: undefined,
    },
  })
  DATA.chat.c0.push(
    { t: 'divider', label: 'Later today' },
    {
      t: 'user',
      text: 'Nice. Now deploy it to staging, clean up the old build folders, and ask me before you touch anything risky.',
    },
    {
      t: 'assistant',
      text: 'On it. I will **read first**, then ask before anything that changes your machine or your servers. Here is the plan:',
    },
    {
      t: 'plan',
      title: 'Deploy to staging',
      steps: [
        { t: 'Read the project and check git status', s: 'done' },
        { t: 'Run the checks you pick', s: 'done' },
        { t: 'Build the project', s: 'run' },
        { t: 'Choose where to deploy', s: 'todo' },
        { t: 'Clean up old build folders', s: 'todo' },
        { t: 'Write the release notes', s: 'todo' },
      ],
    },
    {
      t: 'toolcall',
      id: 'tc1',
      name: 'Read files',
      arg: 'src/zodPlay.js, src/zodPlayWorld.js, package.json',
      status: 'ok',
      ms: 84,
      kind: 'file',
      result: ['src/zodPlay.js        182 lines', 'src/zodPlayWorld.js    96 lines', 'package.json           9 lines'],
    },
    {
      t: 'toolcall',
      id: 'tc2',
      name: 'Search code',
      arg: '"deploy" in src/',
      status: 'ok',
      ms: 41,
      kind: 'search',
      result: [
        'src/stage.js:14   export function deploy(target) {',
        'src/stage.js:31   // deploy(target) is called by the CLI',
        '2 matches in 1 file',
      ],
    },
    {
      t: 'alert',
      level: 'info',
      title: 'Reading only',
      text: 'These steps are read-only. Nothing on your computer has changed yet.',
    },
    {
      t: 'approval',
      id: 'ap1',
      risk: 'low',
      title: 'Run a command',
      desc: 'I want to check what has changed since your last commit. This only reads.',
      code: 'git status --short\ngit diff --stat',
    },
    {
      t: 'output',
      when: { id: 'ap1', v: 'approved' },
      cmd: 'git status --short',
      lines: [' M src/stage.js', '?? src/zodPlay.js', '?? src/zodPlayWorld.js', '?? src/zodPlayPixels.js'],
      exit: 0,
    },
    {
      t: 'alert',
      when: { id: 'ap1', v: 'approved' },
      level: 'warning',
      title: '3 files are not committed yet',
      text: 'A deploy would include them. You can review the changes first, or let me stash them.',
      actions: [
        { label: 'Review changes', tab: 2 },
        { label: 'Stash them', toast: 'Stashed 3 files (demo)' },
      ],
    },
    {
      t: 'assistant',
      when: { id: 'ap1', v: 'denied' },
      text: 'No problem — I will skip the git check and assume everything is committed.',
    },
    {
      t: 'choice',
      id: 'ch1',
      multi: true,
      q: 'Which checks should I run before building?',
      options: [
        { v: 'tests', label: 'Unit tests', desc: 'About 8 seconds' },
        { v: 'lint', label: 'Lint', desc: 'Style and common mistakes' },
        { v: 'types', label: 'Type check', desc: 'Slower, about 40 seconds' },
        { v: 'e2e', label: 'Browser tests', desc: 'Needs Chrome; about 2 minutes' },
      ],
      submit: 'Run checks',
    },
    { t: 'assistant', text: 'Tests and lint passed. Here is the part of the test output that matters:' },
    {
      t: 'output',
      cmd: 'npm test -- --run',
      lines: [
        '✔ cards fall and land (12 ms)',
        '✔ shatter then reform restores the card (31 ms)',
        '✔ melt returns every pixel (27 ms)',
        'warn  1 test is slow: pixels.spec.js (212 ms)',
        '',
        'Test Files  2 passed (2)',
        '     Tests  10 passed (10)',
        '  Duration  1.84 s',
      ],
      exit: 0,
    },
    {
      t: 'diff',
      file: 'src/zodPlayWorld.js',
      lines: [
        ' step(dt) {',
        '-  b.vy += 2400 * dt;',
        '+  b.vy += this.g * dt;',
        '   b.x += b.vx * dt;',
        '+  b.lean = clamp(b.vx * 0.0012, -0.35, 0.35);',
        ' }',
      ],
    },
    {
      t: 'alert',
      level: 'danger',
      title: 'Last night’s deploy failed',
      text: 'ENOSPC: no space left on device, write. The build folder filled the disk. I can free space safely in a later step.',
      actions: [
        { label: 'View log', toast: 'Opening log (demo)' },
        { label: 'Retry deploy', toast: 'Retrying (demo)' },
      ],
    },
    {
      t: 'approval',
      id: 'ap2',
      risk: 'medium',
      title: 'Run the build',
      desc: 'This runs the project build. It writes to the dist/ folder and takes about 12 seconds.',
      code: 'npm run build',
    },
    {
      t: 'output',
      when: { id: 'ap2', v: 'approved' },
      cmd: 'npm run build',
      lines: [
        'vite v5.2.0 building for production…',
        '✔ 38 modules transformed',
        'dist/index.html            0.46 kB',
        'dist/assets/index.js     212.30 kB',
        'warn  chunk is larger than 200 kB',
        '✔ built in 12.4s',
      ],
      exit: 0,
    },
    {
      t: 'alert',
      when: { id: 'ap2', v: 'approved' },
      level: 'success',
      title: 'Build finished',
      text: 'Built 38 files in 12.4 s. The output is 1.2 MB.',
    },
    {
      t: 'assistant',
      when: { id: 'ap2', v: 'denied' },
      text: 'Understood — I will not build. We can deploy the last successful build instead if you want.',
    },
    {
      t: 'choice',
      id: 'env',
      q: 'Where should I deploy it?',
      options: [
        { v: 'staging', label: 'Staging', desc: 'Safe — only your team sees it', tag: 'Recommended' },
        { v: 'preview', label: 'Preview link', desc: 'A temporary URL that expires in 7 days' },
        { v: 'prod', label: 'Production', desc: 'Real users will see it immediately', tag: 'Risky' },
      ],
    },
    {
      t: 'progress',
      when: { id: 'env', v: 'staging' },
      label: 'Deploying to staging',
      pct: 0.62,
      sub: 'Uploading 24 of 38 files · 1.1 MB/s',
    },
    {
      t: 'alert',
      when: { id: 'env', v: 'staging' },
      level: 'success',
      title: 'Live on staging',
      text: 'https://staging.zod.app/canvas-stage is ready. Nothing in production changed.',
    },
    {
      t: 'assistant',
      when: { id: 'env', v: 'preview' },
      text: 'Done — a preview link was created. It expires in **7 days**.',
    },
    { t: 'sources', when: { id: 'env', v: 'preview' }, items: ['Deploy docs', 'Preview links', 'Release checklist'] },
    {
      t: 'approval',
      id: 'ap3',
      when: { id: 'env', v: 'prod' },
      level: 'danger',
      title: 'Deploy to production',
      desc: 'This publishes the build to real users right away. You can roll back to the previous version, but anyone who loads the page in the meantime will see the new one.',
      items: ['staging.zod.app  →  zod.app', '38 files, 1.2 MB', 'Previous version kept for rollback'],
      confirm: 'I understand real users will see this',
      approve: 'Deploy to production',
    },
    {
      t: 'toolcall',
      id: 'tc3',
      name: 'Edit file',
      arg: 'CHANGELOG.md',
      status: 'ok',
      ms: 19,
      kind: 'edit',
      result: ['+ ## 0.4.0 — Zod Play', '+ - Cards you can throw, shatter and melt', '+ - Frame counter in the corner'],
    },
    {
      t: 'toolcall',
      id: 'tc4',
      name: 'Fetch URL',
      arg: 'https://staging.zod.app/health',
      status: 'err',
      ms: 5002,
      kind: 'web',
      result: ['error  request timed out after 5000 ms', 'retrying in 2 s…'],
    },
    {
      t: 'toolcall',
      id: 'tc5',
      name: 'Run command',
      arg: 'du -sh dist-old build-2026-10 .cache/zod',
      status: 'ok',
      ms: 112,
      kind: 'term',
      result: ['1.2G   dist-old', '380M   build-2026-10', '210M   .cache/zod'],
    },
    {
      t: 'approval',
      id: 'ap4',
      level: 'danger',
      title: 'Delete old build folders',
      desc: 'You asked me to clean up. These folders will be removed permanently — they are not moved to the trash.',
      items: [
        'dist-old/          214 files  ·  1.2 GB',
        'build-2026-10/      96 files  ·  380 MB',
        '.cache/zod       1,402 files  ·  210 MB',
      ],
      confirm: 'I have checked the list and want these deleted',
      approve: 'Delete permanently',
      deny: 'Keep them',
    },
    { t: 'form', id: 'rel', q: 'What should I call this release?', ph: 'for example: Zod Play 0.4' },
    {
      t: 'assistant',
      text: 'Here is a summary of what happened and what is waiting on you:\n\n- **Done:** read the project, ran the checks, showed the diff\n- **Waiting on you:** the build, the deploy target and the cleanup\n- **Risky:** a production deploy and deleting folders — both need a typed confirmation\n\nThe code I changed, for reference:\n\n```js\nconst lean = clamp(b.vx * 0.0012, -0.35, 0.35);\nb.angle += (lean - b.angle) * Math.min(1, dt * 10);\n```\n\nPress `Alt+↑` and `Alt+↓` to jump between messages.',
    },
    tail,
  )
  Object.keys(DATA.bsDefault).forEach((k) => {
    if (DATA.bsDefault[k] !== undefined && !(k in st.bs)) st.bs[k] = DATA.bsDefault[k]
  })
}

/* =====================================================================
   ZOD APP PAGES — data comes from the real project (zod/zod-marketplace):
   its settings controls, 29-connector catalog, built-in and ready-made routines,
   soul parts, tool list and languages. Pages: Connectors, Routines,
   Messaging, Operations, Learning, Library, Notifications and the Zod object.
   ===================================================================== */
export const ZD = {}
