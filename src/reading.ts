// Highlights. Estimate the cost of the text on each card, excluding the linked page.
// The pace is an explicit assumption. There is no session timer.
export const WORDS_PER_MINUTE = 200

type PickText = { title: string; why: string; score?: number }
type Selection = { indices: number[]; seconds: number }

export function readingSeconds(pick: PickText): number {
  const words = (pick.title + ' ' + pick.why).match(/\S+/g)?.length ?? 0
  return Math.max(1, Math.ceil((words * 60) / WORDS_PER_MINUTE))
}

// For a fixed allowance, maximise total predicted relevance. Model scores
// are estimates of usefulness. Ties go to the quicker set, then the earlier ranks.
export function fitReadingTime(picks: readonly PickText[], limit: number | null): Selection {
  const costs = picks.map(readingSeconds)
  const total = costs.reduce((sum, seconds) => sum + seconds, 0)
  if (limit === null || limit >= total) {
    return { indices: picks.map((_, index) => index), seconds: total }
  }
  const budget = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0
  // Edited archive examples only have an order. Keep that priority without
  // assigning artificial scores to the examples.
  if (picks.some((pick) => !Number.isFinite(pick.score))) {
    const indices: number[] = []
    let seconds = 0
    costs.forEach((cost, index) => {
      if (seconds + cost <= budget) {
        indices.push(index)
        seconds += cost
      }
    })
    return { indices, seconds }
  }

  // 0/1 knapsack. Work backwards so each pick is available at most once.
  type Plan = Selection & { relevance: number }
  const best: Plan[] = Array.from({ length: budget + 1 }, () => ({ indices: [], seconds: 0, relevance: 0 }))
  for (let i = picks.length - 1; i >= 0; i--) {
    const cost = costs[i]
    for (let room = budget; room >= cost; room--) {
      const rest = best[room - cost]
      const relevance = rest.relevance + picks[i].score!
      const seconds = rest.seconds + cost
      const previous = best[room]
      if (relevance > previous.relevance || (relevance === previous.relevance && seconds <= previous.seconds)) {
        best[room] = { indices: [i, ...rest.indices], seconds, relevance }
      }
    }
  }
  const { indices, seconds } = best[budget]
  return { indices, seconds }
}

// Highlights scales to each edition. Reserve enough space for the first
// pick to be eligible, and leave at least one item for the full view.
export function highlightIndices(picks: readonly PickText[]) {
  if (picks.length < 2) return picks.map((_, index) => index)
  const costs = picks.map(readingSeconds)
  const total = costs.reduce((sum, cost) => sum + cost, 0)
  const limit = Math.max(costs[0], Math.floor((total * 2) / 3))
  return fitReadingTime(picks, limit).indices
}
