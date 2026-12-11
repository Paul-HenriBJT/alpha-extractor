import type { StoredAlpha } from './store.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function shortDate(d = new Date()) {
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

export function digestTitle(kept: number, posts: number, d = new Date()) {
  return `Your alpha, ${shortDate(d)}: ${kept} kept from ${posts.toLocaleString('en-US')} posts`
}

// The Digest as a Markdown file: at most ten items, each with its source and its Why line.
export function digestMarkdown(alphas: StoredAlpha[], postsRead: number, d = new Date()): string {
  const head = `# ${digestTitle(alphas.length, postsRead, d)}\n`
  if (alphas.length === 0) return `${head}\nNothing cleared the bar today. That is the point.\n`
  const rows = alphas.map(
    (a) => `## ${a.rank}. ${a.title}\n\n${a.source}\n\n**Why:** ${a.why}\n\n<${a.url}>\n`,
  )
  return `${head}\n${rows.join('\n')}`
}

// The same Digest for the terminal.
export function digestText(alphas: StoredAlpha[], postsRead: number, d = new Date()): string {
  const head = digestTitle(alphas.length, postsRead, d)
  if (alphas.length === 0) return `${head}\n\nNothing cleared the bar today. That is the point.\n`
  const rows = alphas.map(
    (a) => `${String(a.rank).padStart(2)}. ${a.title}\n    ${a.source}\n    Why: ${a.why}\n    ${a.url}\n`,
  )
  return `${head}\n\n${rows.join('\n')}`
}
