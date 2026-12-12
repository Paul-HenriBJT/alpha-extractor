# How the algorithm works

This page answers two questions, with nothing left out:

1. **What data goes in?**
2. **How is it sorted?**

The numbers, the instruction and the example on this page are checked against the code by a test ([test/docs.test.ts](test/docs.test.ts)). If the code changes and this page does not, the test fails.

## The goal

Most feeds are sorted by a guess of what will keep you there. Their goal is your time.

This algorithm has the opposite goal: the most alpha for the least reading. So it is built to keep very little. The default is up to 10 posts a day, each with one line saying why. A day with nothing kept is a correct result, not a failure.

## One run, start to end

```
your sources ──read──▶ posts ──select──▶ candidates ──rank──▶ up to your limit, each with a why
 connectors         5 fields each    plain rules         the model judges,
                                      no model            the code sets the limits
```

- **Read** collects. It decides nothing.
- **Select** is plain rules. No model is involved.
- **Rank** is the only place where a language model judges. Code holds the limits around it.

## 1. What data goes in

### The five fields used for ranking and selection

Whatever the source is, its connector must hand back each post in one shape ([src/types.ts](src/types.ts)). These 5 fields are all the algorithm knows about the outside world.

| Field | What it is | Who uses it |
| --- | --- | --- |
| `guid` | The post's id inside its source | The store, so a post is never kept twice |
| `title` | The title, markup removed, at most 220 characters | The model, and you |
| `url` | The link | You. The model never sees it |
| `snippet` | The start of the text, markup removed, at most 400 characters (600 for X) | The model sees its first 220 characters |
| `published` | When it was published | The select step. The model never sees it |

The optional `readerText` field carries plain text for reading on the website. It stays outside the ranking prompt.

There is no field for likes, reposts, views, votes, comment counts or follower counts. A connector cannot pass them on, because there is nowhere to put them.

What each connector takes from its source is written in the connector itself, and listed in [CONNECTORS.md](CONNECTORS.md). To print it for your own setup:

```bash
./extract connectors
```

Two sources arrive already filtered by popularity, before the algorithm sees anything. That is a property of the source, not of the algorithm, and you can choose otherwise:

- The Hacker News feed in the packs only carries posts with 100 points or more.
- A subreddit is read as its top posts of the day, in the order Reddit gives.

### From you: 3 things

| What | Detail |
| --- | --- |
| Your focus | One text, in your words: what counts as alpha for you. If you leave it empty and use packs, the topics of your packs are used. |
| Your Keep and Skip answers | The titles of the last 30 posts you answered on, newest first, and which answer you gave. |
| What you were already shown | Posts kept in an earlier Digest are never shown again. |

Nothing else about you goes in. No name, no clicks, no reading time, no location, and nothing from other readers.

## 2. How it is sorted

### Step 1. Select: which posts are looked at

Plain rules, in this order ([src/select.ts](src/select.ts)):

1. Take the posts published in the last 24 hours.
2. Drop the posts you were already shown in a Digest.
3. Sort by time, newest first, and keep at most 220.
4. If fewer than 15 are left, start again with the last 72 hours.

What these rules mean in practice:

- **Recency decides who gets a chance.** On a day with more than 220 new posts, the oldest ones are never looked at.
- **A post gets its chance in the 24 hours after it is published.** If you run it less than once a day, posts in the gap are missed, unless the day is thin.
- **A kept post is never shown twice.** A post that was cut can be looked at again, if it is still inside the window at the next run.
- **No source is favoured.** There is no weight and no quota per source. A source that posts a lot takes more of the 220 places.

### Step 2. Rank: which posts are kept

The model is given three things, and only these ([src/rank.ts](src/rank.ts), `buildPrompt`).

**The instruction.** It is the same for every reader and every day:

```
You are the Extractor for one busy reader. From today's posts you keep only the few that are real alpha for them: early, specific, useful signal that fits their focus. Cut generic news, opinion without new facts, promotions, duplicates and anything off-focus. Prefer primary sources and concrete facts (a release, a number, a round, a result).
For each kept post write a Why line: one plain sentence under 22 words saying why it matters to this reader. The reader sees the title right above it, so never repeat the title's facts or names. Say only what it changes or signals for this reader: who it threatens, what it makes possible, which trend it confirms, what to watch next. No hype words (game-changer, revolutionary, insane, huge), no emoji, no exclamation marks, no "this post".
Return JSON: {"picks":[{"i":<index>,"score":<0-100>,"why":"..."}]} with at most 10 picks, best first, each index once. Only include posts scoring 50 or more.
```

**Your focus and your answers, then the list of posts.** One line per post: its place in the list, the name of its source, its title, then up to 220 characters of its text. The text is left out when it is empty or the same as the title. The list is in the order of step 1, newest first.

Here is a complete example with 3 posts:

```
Reader's focus: AI agents and the tools to build them
They kept items like:
- A lab releases an open model that runs on a laptop
They skipped items like:
- Ten prompts every founder should know

Posts (3):
[0] (Example Lab blog) Our new model is 3 times cheaper to run :: Today we release a model that matches our last one at a third of the cost. Weights and prices inside.
[1] (@builder) Shipped: agents can now resume after a crash
[2] (Tech news site) Opinion: is AI overhyped?
```

That is everything the model sees. It does not see the links, the dates, who you are, or anything about how other people reacted to a post. It does not open the links.

**The answer.** The model answers with the posts it keeps. For each: its place in the list, a score from 0 to 100, and the Why line.

**The limits.** Code then applies these rules to the answer, whatever the model said (`parsePicks`):

1. A pick must point at a post in the list, with a number for the score and a text for the why.
2. The score is rounded and held between 0 and 100.
3. A pick scoring under 50 is dropped.
4. Each post is kept once.
5. Picks are sorted by score, highest first. Equal scores keep the model's order.
6. At most 10 are kept by default. A personal feed can choose a limit from 1 to 50. The same limit goes into the ranking prompt and the final cut.

An explicit empty list is a valid quiet day. A missing list or a nonempty list with no usable picks triggers a retry. If the answer cannot be read, the ranking is tried up to 4 times in all. Then the run fails with an error. It never falls back to a guess.

### Who decides what

| Decision | Decided by |
| --- | --- |
| Which posts are looked at | Rules in code (step 1) |
| Which posts are alpha, and their score | The model, reading the instruction, your focus and your answers |
| The bar a post must clear | Code: a score of 50 |
| The order of the Digest | Code: by score, highest first |
| How many posts at most | 10 by default, adjustable from 1 to 50 |
| The words of the Why line | The model. Code cuts it at 220 characters and removes exclamation marks |
| Two sources carrying the same story | The model. It is told to cut duplicates, and no code checks it |

### The score

The score is one number from 0 to 100, given by the model. There is no formula behind it and no sub-scores. It is a judgement, not a measurement: it lets the code set a bar and an order within one run. Do not compare scores between days, or between two models.

### How it learns from you

When you answer Keep or Skip, the title of that post joins the list the model is shown on the next runs, under "They kept items like" or "They skipped items like". The last 30 answers are used.

That is all learning means here. No model is trained on you, no profile is computed, no weights are stored, and nothing you do reaches another reader's Extractor. Your answers steer the model's judgement. They do not guarantee a result.

## 3. How Highlights weighs value against reading effort

[reading.ts](src/reading.ts) is the same selector used by the web feed. It estimates a card’s reading cost from its title and explanation at 200 words per minute, rounded up to whole seconds. It leaves out the time spent on the linked article.

For Highlights, the allowance is two thirds of the total estimated effort, rounded down, with enough room to consider the first pick. A 0/1 knapsack search maximises the sum of predicted relevance scores within that allowance. Ties favour lower effort, then earlier ranks. The original order is preserved. An unscored archive keeps its editorial priority.

The score is a prediction. The word count is an estimate. Neither comes from watching how long someone stays on the site. The full ranked list remains available.

## 4. What it does not do

- **It takes no engagement data.** No likes, views, votes or comment counts, from any source.
- **It has no ads, no paid placement and no boosted source.**
- **It ignores time on site.** Opens, clicks and scrolling do not influence ranking.
- **It does not use other readers.** Your Extractor never sees what anyone else kept or skipped.
- **It does not read the articles.** The model judges on the title and the start of the text. A misleading title can mislead it.
- **It does not check facts.** It ranks what your sources publish.

## 5. Limits worth knowing

- **The same input can give a different Digest.** A language model is not exact. Run it twice and one or two posts may differ.
- **The model can be wrong.** It can keep something weak or cut something good. Keep and Skip are how you correct it.
- **The result depends on the model.** When you run it yourself, the model is the one you chose.
- **Busy days favour the newest.** See step 1: past 220 posts, the oldest are not looked at.
- **It is only as good as your sources.** It finds the alpha in what you connect. It does not go looking elsewhere.

## 6. The numbers

Every limit is a named constant in the code.

| What | Value | Constant | File |
| --- | --- | --- | --- |
| Highest custom pick limit | 50 | `MAX_PICK_LIMIT` | src/rank.ts |
| Most posts in one Digest by default | 10 | `MAX_KEPT` | src/rank.ts |
| Score a post needs to be kept | 50 | `MIN_SCORE` | src/rank.ts |
| Most words in a Why line, as asked of the model | 22 | `WHY_MAX_WORDS` | src/rank.ts |
| Keep and Skip answers the model is shown | 30 | `FEEDBACK_MEMORY` | src/rank.ts |
| Tries for one ranking | 4 | `RANK_ATTEMPTS` | src/rank.ts |
| Most posts one ranking looks at | 220 | `MAX_CANDIDATES` | src/select.ts |
| Normal window, in hours | 24 | `WINDOW_HOURS` | src/select.ts |
| Window on a thin day, in hours | 72 | `WIDE_WINDOW_HOURS` | src/select.ts |
| Fewer posts than this makes a day thin | 15 | `MIN_POOL` | src/select.ts |
| A paid source is read at most once in this many hours | 20 | `FRESH_HOURS` | src/select.ts |

## 7. Check it yourself

You do not have to trust this page.

```bash
./extract run --prompt
```

prints the exact words the model would be sent today, without calling a model.

```bash
./extract explain
```

prints the record of your last run: how many sources were read, how many posts were in the window, how many went to the model, what was kept with which score, and what was cut. The exact words sent and the model's raw answer are saved in `.extractor/last-run.json`.

The main steps are in [src/select.ts](src/select.ts), [src/rank.ts](src/rank.ts) and [src/extract.ts](src/extract.ts). Highlights lives in [src/reading.ts](src/reading.ts).

## 8. The hosted version

[alpha-extract.nanocorp.app](https://alpha-extract.nanocorp.app) runs steps 1 and 2 with this same code. What differs is around them:

- **The model.** It ranks with Gemini 3.6 Flash, at a temperature of 0.3.
- **The schedule.** The first edition runs at setup. A daily job refreshes active feeds at 07:00 UTC.
- **Shared reads.** Each source is read at most once in 20 hours, for everyone who follows it. Only the reading is shared. The ranking is yours alone.
- **X accounts.** They are read with the service's own X token. At most 3,000 X posts a month go into one Extractor.
- **Your email.** Only readers who opt in need to provide an email for delivery. It is never part of what is ranked.

### If the ranking service is unavailable

The hosted feed uses [rankHosted](src/hosted.ts) to make one last attempt with up to 80 recent candidates after the regular retries fail. If the service is still unavailable, it shows at most five recent items from distinct sources within your chosen limit. The explanation labels each as unranked. These entries share a placeholder floor score for storage. A valid result with zero picks stays empty.
