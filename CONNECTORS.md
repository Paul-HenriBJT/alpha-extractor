# Connect any source

A source can be anything that publishes: a site, an account, an API, a mailbox, a database. The Extractor reads each one through a **connector**.

A connector does two jobs. It recognises what you paste, and it reads posts. Whatever the source is, the posts come back in one shape with 5 fields. That shape is the whole contract. The algorithm never sees anything else, so adding a source never changes how posts are sorted. See [ALGORITHM.md](ALGORITHM.md).

There are three ways to connect a source, from least work to most.

## 1. Paste it

```bash
./extract add stratechery.com @karpathy r/LocalLLaMA
```

The connectors that come with the Extractor:

| Kind | Source | What it takes from each post |
| --- | --- | --- |
| `x` | X account | The account's own posts of the last 24 hours, at most 10: the text (the first 140 characters as the title, up to 600 as the text), the link and the time. No reposts, no replies. Not the likes, reposts or views. |
| `reddit` | Subreddit | The 15 top posts of the day as Reddit orders them: title, link, time, and the first 400 characters of the text. Not the votes, not the comments. |
| `json` | JSON address | Only the fields you map: title, link, date, id, and the first 400 characters of the text. At most 60 posts a read. |
| `rss` | Site with a feed | Each entry's title, link and date, and the first 400 characters of its summary with the markup removed. At most 60 entries a read. |
| `hn` | Hacker News | Each entry's title, link and date, and the first 400 characters of its summary with the markup removed. At most 60 entries a read. |

- **Sites with a feed** cover most of the written web: blogs, newsletters, news sites, podcasts. Paste the address of the site and the feed is found for you.
- **X accounts** need your own X API token in `X_BEARER_TOKEN`. X bills each post read, so an account is read at most once in 20 hours. Without a token they are skipped and the rest still runs.
- **Subreddits** often fail: Reddit refuses most reads that come without an account.

To see the list for your own setup, with the connectors you added:

```bash
./extract connectors
```

## 2. A JSON address, with no code

Most public APIs answer with JSON. For those you write no code: you add a source of kind `json` to `extractor.json`, and say where the posts are in the answer and which field is what.

```json
{
  "kind": "json",
  "key": "json:ask-hn",
  "name": "Ask HN",
  "url": "https://news.ycombinator.com/ask",
  "feed_url": "https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn",
  "config": {
    "items": "hits",
    "id": "objectID",
    "title": "title",
    "link": "url",
    "text": "story_text",
    "date": "created_at"
  }
}
```

| In `config` | Meaning |
| --- | --- |
| `items` | Where the list of posts is in the answer, as a path such as `data.children`. Leave it out when the answer is the list itself. |
| `title` | Path to the title inside one post. Required. |
| `link`, `text`, `id` | Paths to the link, the text and a stable id. Optional. |
| `date` | Path to the date: a text date, or seconds or milliseconds since 1970. Optional. |
| `headers` | Sent with the request. A value can name a setting, so a key stays out of the file: `"Authorization": "Bearer ${MY_TOKEN}"`. |

## 3. Write a connector

For anything else, a connector is one object in one file. This is the whole interface ([src/connect.ts](src/connect.ts)):

```ts
type Connector = {
  kind: string        // the kind of source it reads, stored on each Source it creates
  name: string        // a short name
  about: string       // one sentence on what it connects to
  takes: string       // what it takes from each post, in plain words
  needs?: string[]    // settings it cannot work without, such as an API token
  metered?: boolean   // true when each read costs money: then read at most once in 20 hours
  recognise?: (input: string, ctx: ReadContext) => Source | null | Promise<Source | null>
  read: (source: Source, ctx: ReadContext) => Promise<Item[]>
  readMany?: (sources: Source[], ctx: ReadContext) => Promise<Map<string, Item[] | Error>>
}
```

- `recognise` gets what someone pasted. It returns a `Source` when the text is one of its sources, and `null` when it is not.
- `read` gets one source and returns its recent posts.
- `readMany` is optional, for a service that can answer for many sources in one call.

`ctx` gives the connector what it may need: `ctx.env` for keys, `ctx.since` for the start of the window, and `ctx.memory(source)`, a small note it can keep for a source between runs, such as an account id or a cursor.

A post is an `Item` ([src/types.ts](src/types.ts)):

```ts
type Item = {
  guid: string      // stable for this post inside its source
  title: string     // plain text
  url: string
  snippet: string   // the start of the text, plain. May be empty
  published: Date
}
```

A full example is [examples/github-releases.ts](examples/github-releases.ts): about 50 lines that turn `github.com/owner/name` into the releases of that repository. To use it, or one of your own, name the file in `extractor.json`:

```json
{
  "connectors": ["./examples/github-releases.ts"]
}
```

```bash
./extract add github.com/vercel/next.js
```

Your connectors are asked first when something is pasted. One of yours with the same `kind` as a built-in replaces it.

### What a connector must respect

1. **Return posts, decide nothing.** A connector collects. Which posts matter is the algorithm's job, and it is the same for every source.
2. **Take only what a post is.** There is no field for likes, views or votes, by design. Do not fold them into the title or the text.
3. **Say what you take.** `takes` is printed by `./extract connectors`. It is how a reader knows what data goes in without reading code.
4. **Keep `guid` stable.** The same post must give the same `guid` on every read, or it is stored twice.
5. **Give the real time.** If the source has no date, leave an invalid date: the post is then dated when it was first read.
6. **Fail loudly.** Throw an error when a read fails. The run reports it and goes on with the other sources.

## The hosted version

[alpha-extract.nanocorp.app](https://alpha-extract.nanocorp.app) reads sites with a feed, Hacker News, subreddits and X accounts today, with these same connectors.

## Text for the web reader

The X and Reddit connectors also return the post body when the API supplies it. RSS and Atom can return longer text from the feed. This optional `readerText` is capped at 50,000 characters per post. Only the original short snippet is used for ranking. The web reader displays the post text without loading a timeline or comments.
