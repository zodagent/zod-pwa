// What the Zod tools may reach while one tool call runs: the chat's own state, the agents and skills, the window, and the self tools (self.js).
export function zodHooks({ ctx, runId, mid, agent, agents, library, llmWrite, approve, emit, approved = false }) {
  return {
    st: ctx,
    tools: ctx.tools,
    self: agent?.self?.(),
    chatId: runId,
    confirm: (text) => (approved ? Promise.resolve(true) : approve(runId, mid, text)), // the person already said yes to this call in the gate: one question, not two
    plan: (plan) => emit(runId, { kind: 'plan', runId, mid, plan }), // the checklist of the reply, for the window
    ui: (action, params) => emit(runId, { kind: 'ui_command', runId, action, params }),
    write: ({ style }) => llmWrite(ctx, style),
    spawn: ({ task }) => agents.spawn({ task }, ctx.settings),
    agents: async () => [true, JSON.stringify(await agents.list())],
    agentResult: ({ id }) => agents.result({ id }),
    skill: ({ skill }) => library.skill(skill),
    runAgent: async ({ agent: name, task }) => {
      const a = await library.agentOf(name)
      return a
        ? agents.spawn({ task, persona: a.body, only: a.tools }, ctx.settings)
        : [false, `no agent called "${name}"`]
    },
  }
}
