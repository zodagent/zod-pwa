// ── One answer from the linked model, for the places that only need text back (a flow's llm step) ─────────────────
// The single turn is a Pi Durable task too: its input and outcome are recorded, cancellation reaches the provider request,
// and a started call is never replayed after a restart.
import { appSettings } from '../core/settings.js'
import { agentConfig } from './provider.js'
import { runProviderOperation } from './provider-task.js'

export async function completeText(
  prompt,
  {
    system = '',
    settings = appSettings(),
    timeoutMs = 90000,
    fetchImpl,
    api,
    context,
    signal,
    source = 'self',
    attended = false,
    readOnly = false,
    authority,
    program = null,
  } = {},
) {
  const cfg = agentConfig(settings)
  if (!cfg.ready) throw new Error(`no model is linked: ${cfg.reason}`)
  return runProviderOperation(
    'text',
    { prompt: String(prompt), system: String(system || ''), timeoutMs },
    { settings, fetchImpl, api, context, signal, source, attended, readOnly, authority, program },
  )
}
