// An X account, through the official X API and your own token. X bills each post read.
import type { Connector, ReadContext } from '../connect.ts'
import type { Item, Source } from '../types.ts'
import { clean, get } from './http.ts'

const X_RE = /^(?:@|(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/)([A-Za-z0-9_]{1,15})\/?$/

// The most posts taken from one account in one read.
export const X_MAX_POSTS = 10

export type XUser = { id: string; username: string }

// Looks up X accounts by handle, up to 100 per call.
export async function lookupXUsers(handles: string[], token: string): Promise<XUser[]> {
  const res = await get(`https://api.x.com/2/users/by?usernames=${encodeURIComponent(handles.join(','))}`, 10000, {
    Authorization: `Bearer ${token}`,
  })
  if (!res.ok) throw new Error(`X lookup HTTP ${res.status}`)
  const body = await res.json()
  return (body?.data ?? []).map((u: any) => ({ id: String(u.id), username: String(u.username) }))
}

// Reads one account's own posts since a time: no reposts, no replies.
export async function readXAccount(user: XUser, token: string, since: Date): Promise<Item[]> {
  const url = `https://api.x.com/2/users/${user.id}/tweets?max_results=${X_MAX_POSTS}&exclude=retweets,replies&start_time=${since.toISOString()}&tweet.fields=created_at,note_tweet`
  const res = await get(url, 10000, { Authorization: `Bearer ${token}` })
  if (!res.ok) throw new Error(`X HTTP ${res.status}`)
  const body = await res.json()
  return (body?.data ?? []).map((t: any) => {
    const original = String(t.note_tweet?.text ?? t.text ?? '')
    const full = clean(original, 600)
    return {
      guid: t.id,
      title: full.length > 140 ? `${full.slice(0, 137).trimEnd()}...` : full,
      url: `https://x.com/${user.username}/status/${t.id}`,
      snippet: full,
      readerText: original.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim().slice(0, 50000),
      published: new Date(t.created_at),
    }
  })
}

// Reads many accounts: one lookup for the accounts not seen before, then each account's posts.
// The account id is kept in the source's memory, so the lookup is paid for once.
async function readMany(sources: Source[], ctx: ReadContext): Promise<Map<string, Item[] | Error>> {
  const token = ctx.env.X_BEARER_TOKEN ?? ''
  const out = new Map<string, Item[] | Error>()
  const known = (s: Source) => ctx.memory(s) as { id?: string; username?: string }
  const unknown = sources.filter((s) => !known(s).id)
  for (let i = 0; i < unknown.length; i += 100) {
    const batch = unknown.slice(i, i + 100)
    try {
      for (const user of await lookupXUsers(batch.map((s) => s.key.replace(/^x:/, '')), token)) {
        const s = batch.find((b) => b.key === `x:${user.username.toLowerCase()}`)
        if (s) Object.assign(ctx.memory(s), user)
      }
    } catch (err) {
      for (const s of batch) out.set(s.key, err instanceof Error ? err : new Error('X lookup failed'))
    }
  }
  await Promise.all(
    sources
      .filter((s) => known(s).id && !out.has(s.key))
      .map(async (s) => {
        const user = { id: known(s).id!, username: known(s).username ?? s.name.replace(/^@/, '') }
        try {
          out.set(s.key, await readXAccount(user, token, ctx.since))
        } catch (err) {
          out.set(s.key, err instanceof Error ? err : new Error('X read failed'))
        }
      }),
  )
  for (const s of sources) if (!out.has(s.key)) out.set(s.key, new Error('X account not found'))
  return out
}

export const x: Connector = {
  kind: 'x',
  name: 'X account',
  about: 'An X account, as @handle or its address, read through the official X API with your own token. X bills each post read.',
  takes: `The account's own posts of the last 24 hours, at most ${X_MAX_POSTS}: the text (the first 140 characters as the title, up to 600 as the text), the link and the time. No reposts, no replies. Not the likes, reposts or views.`,
  needs: ['X_BEARER_TOKEN'],
  metered: true,
  recognise: (input) => {
    const handle = input.match(X_RE)?.[1]
    if (!handle) return null
    return { key: `x:${handle.toLowerCase()}`, kind: 'x', name: `@${handle}`, url: `https://x.com/${handle}` }
  },
  read: async (source, ctx) => {
    const got = (await readMany([source], ctx)).get(source.key)
    if (got instanceof Error) throw got
    return got ?? []
  },
  readMany,
}
