import { defineCapability } from '../../shared/capability/kernel.js'
import { registry } from '../capability/bridge.js'
import { startEffectStore } from '../capability/effects.js'
import { appSettings } from '../core/settings.js'
import { completeText } from './complete.js'
import { agentConfig } from './provider.js'
import { providerWindow } from './provider-task.js'

const capabilities = [
  defineCapability({
    id: 'model.window',
    tool: 'model_window',
    summary: 'Read the linked model’s context window from its provider.',
    input: { json: { type: 'object', properties: {}, additionalProperties: false } },
    risk: 'external',
    untrusted: true,
    confirm: () => 'ask the linked provider for the model’s context window',
    run: (_args, ctx) =>
      providerWindow(agentConfig(appSettings()), {
        source: ctx.source,
        attended: ctx.source === 'person',
        api: ctx.api, // a script's call belongs to its run: that run's own authority is looked up from the conversation
        authority: ctx.source === 'person' ? ctx.authority : undefined,
      }),
  }),
  defineCapability({
    id: 'model.ask',
    tool: 'model_ask',
    summary:
      'Ask the linked model one question from a routine and get the answer (json: true parses it): for a step that needs judgement.',
    input: {
      json: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          system: { type: 'string' },
          json: { type: 'boolean', description: 'the answer is JSON: it comes back parsed as `json`' },
        },
        required: ['prompt'],
        additionalProperties: false,
      },
    },
    risk: 'external',
    untrusted: true,
    confirm: () => 'ask the linked model a question',
    run: async (args, ctx) => {
      const text = await completeText(args.prompt, {
        system: args.json ? `${args.system || ''}\nAnswer with JSON only.`.trim() : args.system,
        api: ctx.api,
        source: ctx.source,
        attended: ctx.source === 'person',
      })
      const raw = String(text?.text ?? text ?? '')
      if (!args.json) return { text: raw }
      try {
        return { text: raw, json: JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')) }
      } catch {
        return { text: raw, json: null, note: 'the answer was not valid JSON' }
      }
    },
  }),
]

startEffectStore()
for (const capability of capabilities) registry.add(capability, { replace: true })
