// Which posts get ranked today. No model here: this step is plain rules.

// The most posts one ranking looks at. The newest win.
export const MAX_CANDIDATES = 220
// A normal day: posts from the last 24 hours.
export const WINDOW_HOURS = 24
// A thin day: look back 72 hours instead.
export const WIDE_WINDOW_HOURS = 72
// Fewer posts than this makes a day thin.
export const MIN_POOL = 15
// A source that costs money to read is read at most once in this many hours.
export const FRESH_HOURS = 20

export type Selection<T> = {
  // The posts handed to the ranking, newest first.
  candidates: T[]
  // The window that was used: WINDOW_HOURS, or WIDE_WINDOW_HOURS on a thin day.
  windowHours: number
  // Posts published inside that window.
  inWindow: number
  // Of those, posts left out because this reader was already shown them.
  alreadyShown: number
  // Of those, posts left out because the limit was reached. They are the oldest.
  overLimit: number
}

// The rules, in order:
//   1. take the posts published in the last WINDOW_HOURS
//   2. drop the posts this reader was already shown in a Digest
//   3. sort by time, newest first, and keep at most MAX_CANDIDATES
//   4. if fewer than MIN_POOL are left, start again with WIDE_WINDOW_HOURS
export function select<T extends { published: Date }>(
  items: T[],
  opts: { now?: Date; shown?: (item: T) => boolean } = {},
): Selection<T> {
  const now = (opts.now ?? new Date()).getTime()
  const pool = (hours: number): Selection<T> => {
    const inWindow = items.filter((it) => it.published.getTime() > now - hours * 3600_000)
    const fresh = inWindow.filter((it) => !opts.shown?.(it)).sort((a, b) => b.published.getTime() - a.published.getTime())
    const candidates = fresh.slice(0, MAX_CANDIDATES)
    return {
      candidates,
      windowHours: hours,
      inWindow: inWindow.length,
      alreadyShown: inWindow.length - fresh.length,
      overLimit: fresh.length - candidates.length,
    }
  }
  const day = pool(WINDOW_HOURS)
  return day.candidates.length < MIN_POOL ? pool(WIDE_WINDOW_HOURS) : day
}

export function selectCandidates<T extends { published: Date }>(
  items: T[],
  opts: { now?: Date; shown?: (item: T) => boolean } = {},
): T[] {
  return select(items, opts).candidates
}
