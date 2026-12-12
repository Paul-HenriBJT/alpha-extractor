# Alpha Extract

**Maximise your alpha, not your screen time.**

Alpha is the useful information you take away from reading. [Alpha Extract](https://alpha-extract.nanocorp.app) builds a finite daily feed from sources you choose. This repository contains the selection rules, ranking prompt, feedback loop and Highlights algorithm. The code is available for inspection and [noncommercial use](LICENSE.md).

[Try a public feed](https://alpha-extract.nanocorp.app/today) · [Read the algorithm](ALGORITHM.md) · [Add a source](CONNECTORS.md)

## Try Highlights with no API key

With Node.js 22.6 or newer, run the following in a terminal.

```sh
git clone https://github.com/Paul-HenriBJT/alpha-extractor.git
cd alpha-extractor
npm run demo
```

The demo uses invented cards with fixed scores. Notice how two shorter posts can beat a single higher-scoring story. Change their titles, explanations or scores in [the example](examples/highlights.ts) and run it again. The selector uses only the words on each card to estimate reading effort.

## How it works

1. Choose your sources and describe a question you want the feed to answer.
2. [Selection](src/select.ts) excludes posts already shown and takes up to 220 recent candidates.
3. [Ranking](src/rank.ts) asks your model to score candidates against that question and your recent Keep and Skip choices. Code enforces the threshold, order and daily limit.
4. [Highlights](src/reading.ts) maximises predicted relevance within a reading budget. The original ranked list stays intact.

The model sees the title, source and snippet for each candidate. It also sees your focus and recent feedback titles. The algorithm never needs clicks, likes, dwell time or other readers’ behaviour. Your model provider receives the ranking inputs when you use a hosted model.

## Run it yourself

Choose a [model](#the-model) and configure its credentials in your shell. Then run the CLI from the project folder.

```bash
npm ci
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
| Claude (the default) | `ant auth login`, or set `ANTHROPIC_API_KEY`. Set `EXTRACTOR_MODEL` to a model available to your account. |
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

[Build a personal feed](https://alpha-extract.nanocorp.app/start) to use the hosted Extractor. The web feed and optional daily email are free. [Premium](https://alpha-extract.nanocorp.app/premium) adds a distraction-free reader and linked TL;DRs. Both plans use the same ranking rules.

The hosted application, account services and billing are maintained separately. See the [hosted service notes](ALGORITHM.md#8-the-hosted-version).

## Tests

```bash
npm test
```

The tests run the real command against a feed, an API and a model served from your own machine. They need no key and no outside network.

## Licence

The [PolyForm Noncommercial License 1.0.0](LICENSE.md) permits inspection, modification and sharing for noncommercial purposes under its terms. Commercial use requires a separate licence.

Required Notice: Copyright 2026 Alpha Extract (https://alpha-extract.nanocorp.app)
