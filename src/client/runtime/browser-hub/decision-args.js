// What a decision row carries besides its text: the reply's real model names (the decision model and the chat model: third-party models, shown by their own names).

export function decisionArgs(st, text, verb) {
  return {
    decision: text,
    ...(verb ? { verb } : {}),
    ...(st.models ? { models: st.models } : {}),
  }
}

/** The names of the two third-party models of a reply. */
export const modelsOf = (provider, decider) => ({ chat: provider.model, decision: decider.model })
