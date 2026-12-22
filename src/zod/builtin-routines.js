// Routines that come with Zod: ordinary routine folders, written into workspace/routines/ once when missing and never overwritten (they are the
// person's to edit or delete). A built-in with code is NOT approved: the person approves it like any other (the Routines list asks).

const AUTHORING = `---
name: Write a routine
when: the person asks for a routine, an extension, or wants Zod to behave differently in some situation
---

A routine is one file (workspace/routines/<id>.js, a function with a header line) or a folder, workspace/routines/<name>/ (lower-case letters, digits,
- or _). A folder can do everything: run by itself, change what the model is told, react to events, answer slash commands, give the model tools. An
extension is a routine folder with a run.js. Write one with zod.routines.save({ name, text, file }); the person sees each save as an Allow / Deny card,
every save is snapshotted and zod.routines.undo brings the last one back. A routine is on until switched off (zod.routines.switch({ name, on })).

CONTEXT.md is the only required file: a header between --- lines, then plain words the model reads while the routine is on.
  name:      what the person sees
  when:      one line: when this routine fits
  runs:      when it runs by itself: weekdays 09:00, daily 08:00, every 15 min, by hand (the default)
  off:       tools to turn off while it is on, e.g. terminal_run, files_write (a routine can only turn things off, never on)
  hooks:     events hooks.js handles: prompt.submit, command.run, tool.call, tool.run, turn.complete, routine.done, ui.panel
  commands:  slash commands hooks.js answers (needs command.run under hooks:)
  tools:     tools the model may call, answered by hooks.js (needs tool.run under hooks:)

run.js is the routine itself: a script body (it has zod and input, and returns its answer). Everything the agent can reach is on zod: chats, files, settings,
folders, the wallpaper, the browser, connectors. It is planned first; if it would change something and nobody is watching, only what is set to allow runs;
the person approves the rest from a chat. Several routines can be on at once.

hooks.js is optional code: ONE function expression, async (event, e, state) => answer. It runs read-only in the sandbox (zod.<family>.<action>
calls that only look are fine; anything that would change something is refused) and never until the person approves these exact files.
The answer may hold: { deny: 'why' } (tool.call, prompt.submit), { rewrite: { text } } and { context } (prompt.submit), { text } (command.run;
the value of a tool.run is { value }), { toast }, { status }, { panel: { title, rows } } (ui.panel), { state } (kept for next time). Return
nothing to carry on. e is what happened: prompt.submit { text }, command.run { command, args }, tool.call { tool, args },
turn.complete { prompt, answer, tools, ms }, routine.done { routine, ok, answer, ms }.
Also allowed in an answer: { sound: 'chime' | 'tick' | 'alert' } and { theme: 'one of the window's color themes' } (the theme lasts while the routine is on).

tests.json is a list of cases, [{ "event": "tool.call", "e": {...}, "expect": { "deny": "text it contains" } }]: write them, then
zod.routines.test({ name }) runs them with no model, and zod.routines.validate({ name }) says what is wrong. zod.routines.describe({ name }) shows what the
person will be asked to allow. Tell the person to approve it in the Routines list; you cannot do that for them.
Keep the words to a page. Never put a key or password in one.
`

const BRIEF = `---
name: Brief
when: the person wants short answers
---

Answer in as few words as will do. Lead with the answer, then at most two short sentences of reason. No lists unless asked. Ask one question at
a time, and only when the work cannot go on without it.
`

const CAREFUL = `---
name: Careful
when: working on something that must not be damaged
hooks: tool.call, command.run
commands: careful
---

Be careful. Before anything that deletes, overwrites or sends something out, say what you are about to do and why. Prefer the smaller change.
A guard in this routine refuses the riskiest shell commands outright; if one is refused, do not look for another way round it: say so.
Type /careful to see what the guard refuses.
`

const CAREFUL_CODE = `async (event, e) => {
  const RISKY = [
    [/\\brm\\s+-[a-z]*r[a-z]*f?\\s+(\\/|~)(\\s|$)/, 'rm -rf of the whole disk or home folder'],
    [/\\bgit\\s+push\\b[^\\n]*--force(?!-with-lease)/, 'git push --force'],
    [/\\bgit\\s+push\\b[^\\n]*--tags/, 'git push --tags'],
    [/\\bmkfs\\b|\\bdd\\s+if=/, 'a command that erases a disk'],
    [/:\\(\\)\\s*\\{\\s*:\\|:&\\s*\\};:/, 'a fork bomb'],
  ]
  if (event === 'command.run') return { text: 'Careful refuses: ' + RISKY.map((r) => r[1]).join('; ') + '.' }
  const cmd = String((e.args && (e.args.command || e.args.cmd)) || '')
  for (const [re, what] of RISKY) if (re.test(cmd)) return { deny: what + ' is refused by the Careful routine' }
}
`

const CAREFUL_TESTS = JSON.stringify(
  [
    { event: 'tool.call', e: { tool: 'terminal_run', args: { command: 'rm -rf /' } }, expect: { deny: 'rm -rf' } },
    {
      event: 'tool.call',
      e: { tool: 'terminal_run', args: { command: 'git push --force origin main' } },
      expect: { deny: 'force' },
    },
    {
      event: 'tool.call',
      e: { tool: 'terminal_run', args: { command: 'git push --force-with-lease' } },
      expect: { deny: false },
    },
    { event: 'tool.call', e: { tool: 'terminal_run', args: { command: 'ls -la' } }, expect: { deny: false } },
    { event: 'command.run', e: { command: 'careful', args: '' }, expect: { text: 'Careful refuses' } },
  ],
  null,
  1,
)

const UPKEEP = `---
name: Look after Zod
when: Zod seems slow, full or untidy, or the person asks how it is doing
---

Use your own tools for Zod's upkeep, in this order. First zod_health: it says how big each folder is, how many chats, routines and notifications there are,
what is old enough to tidy, and how full the disk is. If something is stale, run zod_tidy WITHOUT apply to see what would go, tell the person in a line, and only
with their yes run it again with apply set. Never tidy chats, routines, secrets or settings; there is no tool for them on purpose. If the disk is nearly full say
so and stop. When you fix something that took work, leave one line with icm_note (kind experience) saying what was wrong and what worked.
`

const REMEMBER = `---
name: Remember the work
when: a job looks like one done before, or the person says "like last time", "again" or "why did you"
---

Before starting a job that may have been done before, look in the ICM: icm_read { op: "search", kind: "experience", query: "<a key word>" }, and "decisions" for a
choice already made. Say in a line what you found and use it. When you finish, or when you decide something that the next session should know, leave one short line
with icm_note: kind objectives for what you were asked, decisions for a choice with its why, experience for what you learned. No secrets, no long text, one idea a line.
`

/** name -> { file: text }. They are written switched off: the person turns one on. */
export const BUILTIN_ROUTINES = {
  write_a_routine: { 'CONTEXT.md': AUTHORING },
  brief: { 'CONTEXT.md': BRIEF },
  look_after_zod: { 'CONTEXT.md': UPKEEP },
  remember_the_work: { 'CONTEXT.md': REMEMBER },
  careful: { 'CONTEXT.md': CAREFUL, 'hooks.js': CAREFUL_CODE, 'tests.json': `${CAREFUL_TESTS}\n` },
}
