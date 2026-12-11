export type SourceKind = 'rss' | 'x' | 'hn' | 'reddit'

// One place an Extractor reads: a site with a feed, an X account, a subreddit.
export type Source = {
  key: string
  kind: SourceKind
  name: string
  url: string
  feed_url?: string | null
}

// One post, as read from a source.
export type Item = { guid: string; title: string; url: string; snippet: string; published: Date }

// What the ranking step sees of a post.
export type Candidate = { title: string; snippet: string; source: string }

// One post the Extractor kept: its place in the list given to the model, a score and the Why line.
export type Pick = { i: number; score: number; why: string }

// What the reader said about a post they were shown before.
export type Feedback = { title: string; feedback: 'keep' | 'skip' | string }

// The language model, as the Extractor needs it: instructions and a question in, text out.
export type Model = (req: { system: string; user: string }) => Promise<string>
