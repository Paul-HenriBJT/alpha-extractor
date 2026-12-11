import Anthropic from '@anthropic-ai/sdk'
import { ModelSetupError } from '../rank.ts'
import type { Model } from '../types.ts'

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5'

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

// Models that can hand a declined request to another model on the server.
const FALLBACK_MODELS = /^claude-(opus-5|sonnet-5-5|fable-5)/

// Ranks with Claude through the official SDK. Credentials come from the environment:
// ANTHROPIC_API_KEY, or the profile saved by `ant auth login`.
export function claudeModel(opts: { model?: string; effort?: Effort } = {}): Model {
  const client = new Anthropic()
  const model = opts.model ?? DEFAULT_CLAUDE_MODEL
  const effort = opts.effort ?? 'medium'
  const fallback = FALLBACK_MODELS.test(model)

  return async ({ system, user }) => {
    try {
      const response = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { effort },
        // If a safety check declines the request, the API retries it on the model it recommends.
        ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      })
      if (response.stop_reason === 'refusal') {
        const category = response.stop_details?.category
        throw new ModelSetupError(`Claude declined to rank today's posts${category ? ` (${category})` : ''}.`)
      }
      return response.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new ModelSetupError('Claude did not accept the credentials. Run `ant auth login` or set ANTHROPIC_API_KEY.')
      }
      if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) {
        throw new ModelSetupError(`Claude model "${model}" is not available to this account: ${err.message}`)
      }
      if (err instanceof Anthropic.BadRequestError) {
        throw new ModelSetupError(`Claude rejected the request: ${err.message}`)
      }
      // Rate limits, overloads and network errors: the SDK already retried. Let the ranking retry too.
      throw err
    }
  }
}
