# Alpha Extract: the Extractor

This is the algorithm behind [Alpha Extract](https://alpha-extract.nanocorp.app), in the open.

Every other feed algorithm is coded to maximise the time you spend. This one is coded for the opposite: the most alpha for the least reading. It reads the sources you choose, keeps at most 10 posts a day, and says why each one matters to you.

You can read every line of it here. You can also run it yourself, with your own model key.

## How it works, in short

Two things matter in a feed algorithm: what data goes in, and how it is sorted. Both are small enough here to state in full.

**What goes in.** From each source, a post is 5 fields: an id, a title, a link, the start of the text, and the time. Nothing else: no likes, no views, no votes. From you: your focus, your Keep and Skip answers, and what you were already shown.

**How it is sorted.** In two steps.

1. **Select**, with plain rules and no model: the posts of the last 24 hours that you were not shown before, newest first, at most 220.
2. **Rank**: a language model reads those posts with your focus and your answers, and scores the ones it would keep. Code then holds the limits: a score of 50 or more, highest first, at most 10.

The full explanation, with the exact instruction the model gets, is in **[ALGORITHM.md](ALGORITHM.md)**. A test checks that page against the code.

You do not have to take the page's word either. After any run:

```bash
./extract explain
```

prints what went in, what was kept with which score, and what was cut.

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
| `./extract connectors` | Lists the kinds of source it can read, and what it takes from each |
| `./extract run` | Reads, ranks, writes today's Digest |
| `./extract run --prompt` | Shows exactly what the model would be asked, and stops |
| `./extract explain` | Shows what went into the last run, and what was kept or cut |
| `./extract keep <n>` and `./extract skip <n>` | Your answer on item n of the last Digest |

Your Extractor lives in plain files in the folder you run from: `extractor.json` (focus, packs, sources) and `.extractor/` (what it read and kept, your answers, and the record of the last run).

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

## Connect any source

Every source is read through a connector, and every connector returns posts in the same 5 fields. So a new source never changes how posts are sorted.

- **Paste it.** Sites with a feed, Hacker News, X accounts and subreddits are built in.
- **A JSON address.** Most public APIs, with a few lines in `extractor.json` and no code.
- **Anything else.** A connector is one object in one file, about 50 lines. [examples/github-releases.ts](examples/github-releases.ts) is a complete one.

The interface and the rules a connector must respect are in **[CONNECTORS.md](CONNECTORS.md)**.

X accounts are read through the official X API with your own token, in `X_BEARER_TOKEN`. X bills each post read. Without a token, X accounts are skipped and everything else still runs.

## The hosted version

[alpha-extract.nanocorp.app](https://alpha-extract.nanocorp.app) runs this same code for you. You set it up in a minute or two, it reads every morning, and the Digest arrives by email at 07:00 UTC.

What the hosted version adds is around the algorithm, not in it. The differences are listed at the end of [ALGORITHM.md](ALGORITHM.md).

It is free today. The plan is a small fee for hosting later, and premium sources after that.

## Tests

```bash
npm test
```

The tests run the real command against a feed, an API and a model served from your own machine. They need no key and no outside network.

## Licence

The code is public under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). In short: you may read it, run it, change it and share it for any non-commercial purpose. A commercial use, such as selling it or running it as a paid service, needs a separate licence from us.

Required Notice: Copyright 2026 Alpha Extract (https://alpha-extract.nanocorp.app)
