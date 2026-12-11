// Which posts get ranked today.

// The most posts one ranking looks at. The newest win.
export const MAX_CANDIDATES = 220
// A normal day: posts from the last 24 hours.
export const WINDOW_HOURS = 24
// A thin day: look back 72 hours instead.
export const WIDE_WINDOW_HOURS = 72
// Fewer posts than this makes a day thin.
export const MIN_POOL = 15
// A source is read at most once in this many hours.
export const FRESH_HOURS = 20

// The newest posts from the last 24 hours that this reader was not shown before.
// On a thin day it looks back 72 hours. Never more than MAX_CANDIDATES.
export function selectCandidates<T extends { published: Date }>(
  items: T[],
  opts: { now?: Date; shown?: (item: T) => boolean } = {},
): T[] {
  const now = (opts.now ?? new Date()).getTime()
  const pool = (hours: number) =>
    items
      .filter((it) => it.published.getTime() > now - hours * 3600_000 && !opts.shown?.(it))
      .sort((a, b) => b.published.getTime() - a.published.getTime())
      .slice(0, MAX_CANDIDATES)
  const day = pool(WINDOW_HOURS)
  return day.length < MIN_POOL ? pool(WIDE_WINDOW_HOURS) : day
}
