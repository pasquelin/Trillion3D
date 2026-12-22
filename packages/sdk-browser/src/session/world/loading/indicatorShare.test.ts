// The loading indicator says one share, the whole opening's, beside its words (`percentOf`,
// `indicator.test.ts`); a step's count stays in figures alone (`indicator.ts`), so a person never
// reads two percentages that disagree. The mutant that turns it red is named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mountLoading } from './indicator.ts'
import { LOADING_WORDS } from './steps.ts'
import { page, state, textOf, wordsOf } from './indicator.fixture.ts'

test('a step’s count is its figures alone, the one share said being the whole opening’s', (t) => {
  // Mutant: the count led by its step's share (`99% · 5954 / 5970`) beside the opening's `42%`.
  const { canvas, boxes } = page(t)
  const shown = mountLoading(canvas, wordsOf())
  const box = () => boxes()[0]
  const pages = { step: 'pages', words: LOADING_WORDS.pages } as const
  shown.show(state({ ...pages, completed: 5954, total: 5970, progress: 0.426 }))
  assert.equal(textOf(box(), 't3l-count'), '5954 / 5970')
  assert.equal(textOf(box(), 't3l-share'), '42%')
  shown.show(state({ ...pages, completed: 5970, total: 5970, progress: 0.43 }))
  assert.equal(textOf(box(), 't3l-count'), '5970 / 5970')
  assert.equal(textOf(box(), 't3l-share'), '43%')
})
