# Alpha Extract: the Extractor

This is the algorithm behind [Alpha Extract](https://alpha-extract.nanocorp.app), in the open.

Every other feed algorithm is coded to maximise the time you spend. This one is coded for the opposite: the most alpha for the least reading. It reads the sources you choose, keeps at most 10 posts a day, and says why each one matters to you.

You can read every line of it here. You can also run it yourself, with your own model key.

## What the algorithm does

One run has three steps. Each is one short file.

1. **Read** ([src/read.ts](src/read.ts)). It reads your sources: any site with a feed, newsletters, Hacker News, and X accounts through the official X API. Subreddits are supported, but Reddit often refuses reads that come without an account.
2. **Select** ([src/select.ts](src/select.ts)). It takes the posts of the last 24 hours that you were not shown before, newest first, at most 220. On a thin day, with fewer than 15 posts, it looks back 72 hours.
3. **Rank** ([src/rank.ts](src/rank.ts)). A language model reads those posts with your focus and your last 30 Keep and Skip answers. It is told to keep at most 10, only posts it scores 50 or more out of 100, and to write a Why line for each: one sentence under 22 words.

That is all of it. No engagement signal goes in: no clicks, no time on page, no streaks. The only inputs are your sources, your focus, and your own Keep and Skip.

The exact instruction the model gets is `buildPrompt` in [src/rank.ts](src/rank.ts). To see it filled in with today's posts, without calling a model:

```bash
./extract run --prompt
```

## Run it yourself

You need Node.js 22.6 or newer, and a language model to rank with.

```bash
npm install
./extract init --pack ai,startups
./extract run
```

`run` prints the Digest and saves it to `digest.md`. Then teach it what was alpha:

```bash
./extract keep 1
./extract skip 4
```

The next run sees those answers.

Not in AI or startups? Start with no pack and bring your own sources:

```bash
./extract init --focus "freight rates, port congestion, new trade rules"
./extract add gcaptain.com splash247.com
./extract run
```

| Command | What it does |
| --- | --- |
| `./extract init [--pack a,b] [--focus "..."]` | Starts your Extractor in the current folder |
| `./extract add <site, @handle or r/subreddit>` | Adds a source. For a site, it finds the feed |
| `./extract remove <name>` | Removes a source you added |
| `./extract focus "..."` | Says what counts as alpha for you |
| `./extract sources` and `./extract packs` | Lists your sources, and the ready-made packs |
| `./extract run` | Reads, ranks, writes today's Digest |
| `./extract run --prompt` | Shows what the model would be asked, and stops |
| `./extract keep <n>` and `./extract skip <n>` | Your answer on item n of the last Digest |

Your Extractor lives in two plain files in the folder you run from: `extractor.json` (focus, packs, sources) and `.extractor/state.json` (what it read and kept, and your answers).

For a Digest every morning, schedule it. With cron, at 07:00:

```
0 7 * * * cd /path/to/your/folder && /path/to/this/repo/extract run
```

On Windows, use `npm run cli -- run` in place of `./extract run`.

### The model

The model that ranks is yours to choose. Put the settings in your shell, or in a `.env` file in the folder you run from.

| Model | Settings |
| --- | --- |
| Claude (the default) | `ant auth login`, or set `ANTHROPIC_API_KEY`. It uses `claude-opus-5-5`. Set `EXTRACTOR_MODEL` to change it: `claude-haiku-5-5` costs far less per run. |
| A model on your own machine, with Ollama | `OPENAI_BASE_URL=http://localhost:11434/v1` and `EXTRACTOR_MODEL=<a model you pulled>` |
| Any other OpenAI-style API | `OPENAI_BASE_URL`, `OPENAI_API_KEY` and `EXTRACTOR_MODEL` |

### X accounts

X accounts are read through the official X API with your own token: set `X_BEARER_TOKEN`. X bills each post read, so each account is read at most once in 20 hours. Without a token, X accounts are skipped and everything else still runs.

## The hosted version

[alpha-extract.nanocorp.app](https://alpha-extract.nanocorp.app) runs this same code for you. You set it up in a minute or two, it reads every morning, and the Digest arrives by email at 07:00 UTC.

What the hosted version adds is around the algorithm, not in it: a database in place of the two files, one shared read of each source for everyone who follows it, and the email. It ranks with Gemini 3.6 Flash.

It is free today. The plan is a small fee for hosting later, and premium sources after that.

## Tests

```bash
npm test
```

The tests run the real command against a feed and a model served from your own machine. They need no key and no outside network.

## Licence

The code is public under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). In short: you may read it, run it, change it and share it for any non-commercial purpose. A commercial use, such as selling it or running it as a paid service, needs a separate licence from us.

Required Notice: Copyright 2026 Alpha Extract (https://alpha-extract.nanocorp.app)
