// What a decision row carries besides its text: the reply's real model names (System 1, the decision model, and System 2, the chat model: third-party models, shown by their own names),
// and, for the small network's own rows, which weights and mapping made the choice (Zod System 3: Zod's model, shown with its version).
import { UNIFIED_PACK } from '../micro/unified-pack.js'
import { MAPPING_VERSION } from './policy-state.js'

export function decisionArgs(st, text, verb, local) {
  return {
    decision: text,
    ...(verb ? { verb } : {}),
    ...(local ? { local: 1, v: UNIFIED_PACK.v.slice(0, 8), map: MAPPING_VERSION } : {}),
    ...(st.models ? { models: st.models } : {}),
  }
}

/** The names of the two third-party models of a reply. */
export const modelsOf = (provider, decider) => ({ chat: provider.model, decision: decider.model })
