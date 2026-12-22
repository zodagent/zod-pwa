// A scripted model for tests: queue the replies it will give (a message, or a function of the request that returns one), and serve it through
// the engine's own model client (agent-under-test.js turns it into an OpenAI-style stream). Nothing here touches a network.
export const fauxText = (text) => ({ type: 'text', text })
export const fauxToolCall = (name, args, { id } = {}) => ({
  type: 'toolCall',
  id: id || `call-${Math.random().toString(36).slice(2, 8)}`,
  name,
  arguments: args,
})
export const fauxAssistantMessage = (content, { stopReason } = {}) => {
  const blocks = typeof content === 'string' ? [fauxText(content)] : Array.isArray(content) ? content : [content]
  return {
    role: 'assistant',
    content: blocks,
    stopReason: stopReason || (blocks.some((b) => b.type === 'toolCall') ? 'toolUse' : 'stop'),
    usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
  }
}
/** The system text of a request's messages. */
export const getCurrentSystemPrompt = (messages) => String(messages.find((m) => m.role === 'system')?.content ?? '')

export function fauxProvider({ models = [{ id: 'faux-1' }] } = {}) {
  let queue = []
  const state = { callCount: 0 }
  const provider = {
    getModels: () => models,
    streamSimple: (_model, context, options) => ({
      result: async () => {
        state.callCount += 1
        const step = queue.shift() ?? fauxAssistantMessage('(no more scripted answers)')
        return typeof step === 'function' ? await step(context, options, state) : step
      },
    }),
  }
  return { provider, state, setResponses: (r) => (queue = [...r]), appendResponses: (r) => queue.push(...r) }
}
