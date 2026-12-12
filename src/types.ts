// One place an Extractor reads: a site with a feed, an X account, an API.
export type Source = {
  // Unique for this source, and starting with its kind: "x:karpathy", "rss:https://example.com/feed".
  key: string
  // Which connector reads it: "rss", "x", "reddit", "hn", "json", or one you wrote.
  kind: string
  // The name shown next to its posts.
  name: string
  // The page a person would open.
  url: string
  // The address the connector reads, when it is not the page itself.
  feed_url?: string | null
  // Anything else the connector needs to know about this source.
  config?: Record<string, unknown>
}

// One post, in the one shape every connector returns.
// The five required fields are all the algorithm uses.
export type Item = {
  // Stable for this post inside its source, so it is never stored twice.
  guid: string
  title: string
  url: string
  // The start of the text, with no markup. May be empty.
  snippet: string
  published: Date
  // Optional source text for the web reader. Never used to build the model prompt.
  readerText?: string
}

// What the ranking step sees of a post: three things, and nothing else.
export type Candidate = { title: string; snippet: string; source: string }

// One post the Extractor kept: its place in the list given to the model, a score and the Why line.
export type Pick = { i: number; score: number; why: string }

// What the reader said about a post they were shown before.
export type Feedback = { title: string; feedback: 'keep' | 'skip' | string }

// The language model, as the Extractor needs it: instructions and a question in, text out.
export type Model = (req: { system: string; user: string }) => Promise<string>
