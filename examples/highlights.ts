// A reproducible illustration with invented posts and fixed scores.
// No model calls, network access, local history or credentials.
import { highlightIndices, readingSeconds } from '../src/reading.ts'

const cards = [
  { title: 'A closer look at search', why: 'The new report compares ranking approaches for small teams with limited access to compute and data.', score: 94 },
  { title: 'Offline search ships', why: 'Your index can stay local.', score: 84 },
  { title: 'A faster crawler', why: 'Existing imports can resume after interruptions.', score: 76 },
]
const selected = new Set(highlightIndices(cards))
console.log('Illustrative feed with fixed relevance scores\n')
console.table(cards.map((card, i) => ({
  Title: card.title, Score: card.score, 'Estimated reading cost (s)': readingSeconds(card),
  Highlights: selected.has(i) ? 'Included' : 'In full feed',
})))
console.log('Selected score', cards.reduce((sum, card, i) => sum + (selected.has(i) ? card.score : 0), 0))
