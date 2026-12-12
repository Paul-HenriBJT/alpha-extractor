// A subreddit: its top posts of the day. Reddit often refuses reads that come without an account.
import type { Connector } from '../connect.ts'
import type { Item } from '../types.ts'
import { readFeed } from './feed.ts'
import { clean, get } from './http.ts'

const SUB_RE = /^(?:\/?r\/|(?:https?:\/\/)?(?:www\.|old\.)?reddit\.com\/r\/)([A-Za-z0-9_]{2,21})\/?$/

// The most posts taken from one subreddit in one read.
export const REDDIT_MAX_POSTS = 15

// Reads a subreddit's top posts of the day. Falls back to its feed when Reddit refuses the JSON.
export async function readReddit(name: string, feedUrl?: string | null): Promise<Item[]> {
  const res = await get(`https://www.reddit.com/r/${name}/top.json?t=day&limit=${REDDIT_MAX_POSTS}`, 9000, { Accept: 'application/json' })
  if (res.ok) {
    const body = await res.json()
    return (body?.data?.children ?? []).map((c: any) => ({
      guid: c.data.id,
      title: clean(c.data.title, 220),
      url: `https://www.reddit.com${c.data.permalink}`,
      snippet: clean(c.data.selftext ?? '', 400),
      readerText: String(c.data.selftext ?? '').trim().slice(0, 50000),
      published: new Date(c.data.created_utc * 1000),
    }))
  }
  return readFeed(feedUrl)
}

export const reddit: Connector = {
  kind: 'reddit',
  name: 'Subreddit',
  about: 'A subreddit, as r/name or its address. Reddit often refuses reads that come without an account, so a subreddit may fail.',
  takes: `The ${REDDIT_MAX_POSTS} top posts of the day as Reddit orders them: title, link, time, and the first 400 characters of the text. Not the votes, not the comments.`,
  recognise: (input) => {
    const name = input.match(SUB_RE)?.[1]
    if (!name) return null
    return {
      key: `reddit:${name.toLowerCase()}`,
      kind: 'reddit',
      name: `r/${name}`,
      url: `https://www.reddit.com/r/${name}/`,
      feed_url: `https://www.reddit.com/r/${name}/top/.rss?t=day`,
    }
  },
  read: (source) => readReddit(source.key.replace(/^reddit:/, ''), source.feed_url),
}
