// A place for a HUMAN-written strategy. Copy this file to strategy.mjs (same folder), write your own rules, and rerun
//   bun run buildScripts/strategy/evaluate.mjs --set dev
// It enters the panel as `human` and is judged on exactly the same scenarios as everything else. It sees only `obs` (40 numbers, names in ENGINEERING_CONTRACT.md) and `legal`
// ({ ops: boolean[13], targets: boolean[13][3], agents: boolean[2] }), never the scenario. An order that is not legal costs 0.3 and a tick.
//   operations: 0 explore, 1 execute, 2 use_llm, 3 use_jev, 4 delegate, 5 verify, 6 recover, 7 skill, 8 memory, 9 consolidate, 10 wait, 11 finish, 12 abandon
export default function strategy(obs, legal, first) {
  const op = legal.ops[11] ? 11 : legal.ops[1] ? 1 : 10
  const target = Math.max(0, legal.targets[op]?.findIndex(Boolean) ?? 0)
  return { op, target, agent: 0 }
}
