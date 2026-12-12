// Continuity for the hosted feed when all normal ranking attempts fail.
// An explicit [] from the model is a valid edition and is never replaced.
import { pickLimit, rank, MIN_SCORE } from './rank.ts'
import type { Candidate, Feedback, Model, Pick } from './types.ts'

export const RETRY_BATCH = 80
export const UNRANKED_LIMIT = 5

export async function rankHosted(
  model: Model,
  input: { focus: string; feedback: Feedback[]; candidates: Candidate[]; limit?: number },
  opts: { wait?: (ms: number) => Promise<void>; onFallback?: () => void } = {},
): Promise<Pick[]> {
  try {
    return await rank(model, input, { wait: opts.wait })
  } catch {
    try {
      return await rank(model, { ...input, candidates: input.candidates.slice(0, RETRY_BATCH) }, { attempts: 1 })
    } catch {
      opts.onFallback?.()
      const seen = new Set<string>()
      const picks: Pick[] = []
      // The input is already newest first. Use a common floor score for storage.
      for (const [i, { source }] of input.candidates.entries()) {
        if (seen.has(source)) continue
        seen.add(source)
        picks.push({
          i,
          score: MIN_SCORE,
          why: 'Recent from ' + source + '. Personalised ranking was unavailable.',
        })
        if (picks.length >= Math.min(UNRANKED_LIMIT, pickLimit(input.limit))) break
      }
      return picks
    }
  }
}
