import { BACKGROUND_CONTEXT } from '../engine/context.js'

const ALWAYS = new Set(['confirm', 'time', 'calculator', 'random', 'context'])
export const toolAllowed = (tools, name) => !tools?.length || ALWAYS.has(name) || tools.includes(name)

const key = (callId) => `zod:tool-authority:${String(callId || '')}`
export const callAuthorityKey = key
export const callOwner = (api, hookCallId = '') => `${api?.conversationId || 'chat'}:${api?.callId || hookCallId || ''}`

export async function readCallAuthority(api, name, context) {
  if (!api?.callId || typeof api.memo !== 'function') return null
  const value = await api.memo(key(api.callId), context || BACKGROUND_CONTEXT)
  if (!value || value.callId !== api.callId || (name && value.tool !== name && value.targetTool !== name)) return null
  return value
}

/** A value with its object keys in sorted order, so two spellings of the same arguments are the same text. */
export const canonicalValue = (value) => {
  if (!value || typeof value !== 'object') return value
  return Array.isArray(value)
    ? value.map(canonicalValue)
    : Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, canonicalValue(value[key])]),
      )
}
