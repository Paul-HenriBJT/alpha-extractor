import { ModelSetupError } from '../rank.ts'
import type { Model } from '../types.ts'

// Ranks with any server that speaks the OpenAI chat completions format:
// OpenAI, Gemini, OpenRouter, or a model running on your own machine with Ollama.
export function openAiCompatibleModel(opts: { model: string; baseUrl?: string; apiKey?: string; timeoutMs?: number }): Model {
  const base = (opts.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
  return async ({ system, user }) => {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(opts.apiKey ? { Authorization: `Bearer ${opts.apiKey}` } : {}) },
      body: JSON.stringify({
        model: opts.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 180000),
    })
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200)
      const message = `${base} answered HTTP ${res.status}${detail ? `: ${detail}` : ''}`
      // A wrong key, model name or address will not fix itself on a second try.
      if ([400, 401, 403, 404].includes(res.status)) throw new ModelSetupError(message)
      throw new Error(message)
    }
    const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] }
    const content = body.choices?.[0]?.message?.content
    return typeof content === 'string' ? content : ''
  }
}
