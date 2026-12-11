import { rank } from './rank.ts'
import { selectCandidates } from './select.ts'
import type { Candidate, Feedback, Model, Pick } from './types.ts'

export type Post = Candidate & { published: Date }
export type Alpha<T> = { post: T; rank: number; score: number; why: string }

// The whole algorithm in one call. Two steps:
// 1. select: the newest posts this reader was not shown before (select.ts)
// 2. rank: the model keeps the few that are alpha for this reader, with why (rank.ts)
// Nothing here optimises for time spent. The only goal is the few posts worth reading.
export async function extract<T extends Post>(input: {
  model: Model
  focus: string
  feedback: Feedback[]
  posts: T[]
  shown?: (post: T) => boolean
  now?: Date
}): Promise<{ candidates: T[]; alphas: Alpha<T>[] }> {
  const candidates = selectCandidates(input.posts, { now: input.now, shown: input.shown })
  if (candidates.length === 0) return { candidates, alphas: [] }
  const picks: Pick[] = await rank(input.model, { focus: input.focus, feedback: input.feedback, candidates })
  return {
    candidates,
    alphas: picks.map((p, n) => ({ post: candidates[p.i], rank: n + 1, score: p.score, why: p.why.slice(0, 220) })),
  }
}
