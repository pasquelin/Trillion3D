// The share of a step the loading indicator leads its count with (`indicator.ts`): rounded down,
// so it says 100% only once the step is whole. The mutant that turns it red is named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mountLoading } from './indicator.ts'
import { LOADING_WORDS } from './steps.ts'
import { page, state, textOf, wordsOf } from './indicator.fixture.ts'

test('a step’s share is rounded down, so 100% waits for the step to be whole', (t) => {
  // Mutant: Math.round, which says 100% at 5954 of 5970.
  const { canvas, boxes } = page(t)
  const shown = mountLoading(canvas, wordsOf())
  const count = () => textOf(boxes()[0], 't3l-count')
  const pages = { step: 'pages', words: LOADING_WORDS.pages } as const
  shown.show(state({ ...pages, completed: 5954, total: 5970 }))
  assert.equal(count(), '99% · 5954 / 5970')
  shown.show(state({ ...pages, completed: 5970, total: 5970 }))
  assert.equal(count(), '100% · 5970 / 5970')
})
