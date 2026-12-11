// The pages that explain the algorithm must say what the code does. These tests fail when they drift.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { BUILT_IN } from '../src/connectors/index.ts'
import { buildPrompt, FEEDBACK_MEMORY, MAX_KEPT, MIN_SCORE, RANK_ATTEMPTS, WHY_MAX_WORDS } from '../src/rank.ts'
import { FRESH_HOURS, MAX_CANDIDATES, MIN_POOL, WIDE_WINDOW_HOURS, WINDOW_HOURS } from '../src/select.ts'

const page = (name: string) => readFileSync(join(import.meta.dirname, '..', name), 'utf8')

// The example shown in ALGORITHM.md. It is built by the real code, so the page cannot invent a format.
export const SAMPLE = {
  focus: 'AI agents and the tools to build them',
  feedback: [
    { title: 'A lab releases an open model that runs on a laptop', feedback: 'keep' },
    { title: 'Ten prompts every founder should know', feedback: 'skip' },
  ],
  candidates: [
    {
      source: 'Example Lab blog',
      title: 'Our new model is 3 times cheaper to run',
      snippet: 'Today we release a model that matches our last one at a third of the cost. Weights and prices inside.',
    },
    { source: '@builder', title: 'Shipped: agents can now resume after a crash', snippet: 'Shipped: agents can now resume after a crash' },
    { source: 'Tech news site', title: 'Opinion: is AI overhyped?', snippet: '' },
  ],
}

test('ALGORITHM.md quotes the instruction and the example exactly as the code builds them', () => {
  const doc = page('ALGORITHM.md')
  const { system, user } = buildPrompt(SAMPLE)
  assert.ok(doc.includes('```\n' + system + '\n```'), `ALGORITHM.md must quote the instruction exactly:\n\n${system}`)
  assert.ok(doc.includes('```\n' + user + '\n```'), `ALGORITHM.md must show the example exactly:\n\n${user}`)
})

test('ALGORITHM.md states every number the code uses', () => {
  const doc = page('ALGORITHM.md')
  const numbers: Record<string, number> = {
    MAX_KEPT,
    MIN_SCORE,
    WHY_MAX_WORDS,
    FEEDBACK_MEMORY,
    RANK_ATTEMPTS,
    MAX_CANDIDATES,
    WINDOW_HOURS,
    WIDE_WINDOW_HOURS,
    MIN_POOL,
    FRESH_HOURS,
  }
  for (const [name, value] of Object.entries(numbers)) {
    assert.match(doc, new RegExp(`\\| ${value} \\| \`${name}\` \\|`), `the numbers table must say ${name} is ${value}`)
  }
  // The same numbers, where the page uses them in a sentence.
  for (const sentence of [
    `published in the last ${WINDOW_HOURS} hours`,
    `keep at most ${MAX_CANDIDATES}`,
    `fewer than ${MIN_POOL} are left, start again with the last ${WIDE_WINDOW_HOURS} hours`,
    `A pick scoring under ${MIN_SCORE} is dropped`,
    `At most ${MAX_KEPT} are kept`,
    `up to ${RANK_ATTEMPTS} times`,
    `The last ${FEEDBACK_MEMORY} answers are used`,
  ]) {
    assert.ok(doc.includes(sentence), `ALGORITHM.md should still say: "${sentence}"`)
  }
})

test('CONNECTORS.md lists every built-in connector with what it takes', () => {
  const doc = page('CONNECTORS.md')
  for (const c of BUILT_IN) {
    assert.ok(doc.includes(`| \`${c.kind}\` | ${c.name} | ${c.takes} |`), `CONNECTORS.md must list ${c.kind} with: ${c.takes}`)
  }
})
