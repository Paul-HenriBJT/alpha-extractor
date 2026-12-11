import { ModelSetupError } from '../rank.ts'
import type { Model } from '../types.ts'
import { openAiCompatibleModel } from './openai-compatible.ts'

type Env = Record<string, string | undefined>

// Which model ranks, decided by the environment. Your key, your choice:
//   Claude (default):       ANTHROPIC_API_KEY, or the profile saved by `ant auth login`
//   Anything OpenAI-style:  OPENAI_BASE_URL and EXTRACTOR_MODEL, with OPENAI_API_KEY when the server wants one
// EXTRACTOR_PROVIDER=claude or =openai forces one. EXTRACTOR_MODEL picks the model.
export function describeModel(env: Env = process.env): { provider: 'claude' | 'openai'; model: string | null } {
  const forced = (env.EXTRACTOR_PROVIDER || '').toLowerCase()
  const hasClaudeKey = !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN)
  const hasOpenAi = !!(env.OPENAI_API_KEY || env.OPENAI_BASE_URL)
  const provider =
    forced === 'openai' ? 'openai' : forced === 'claude' || forced === 'anthropic' ? 'claude' : hasOpenAi && !hasClaudeKey ? 'openai' : 'claude'
  return { provider, model: env.EXTRACTOR_MODEL || null }
}

export async function modelFromEnv(env: Env = process.env): Promise<{ model: Model; label: string }> {
  const { provider, model } = describeModel(env)
  if (provider === 'openai') {
    if (!model) {
      throw new ModelSetupError('Set EXTRACTOR_MODEL to the model to rank with, for example the name of a model you pulled with Ollama.')
    }
    return {
      model: openAiCompatibleModel({ model, baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY }),
      label: `${model} at ${env.OPENAI_BASE_URL || 'api.openai.com'}`,
    }
  }
  // Loaded only when used, so other providers run without the Claude SDK.
  const { claudeModel, DEFAULT_CLAUDE_MODEL } = await import('./anthropic.ts')
  const effort = env.EXTRACTOR_EFFORT as 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined
  return { model: claudeModel({ model: model ?? undefined, effort }), label: model ?? DEFAULT_CLAUDE_MODEL }
}
