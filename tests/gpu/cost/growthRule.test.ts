// The cost proof's rule of growth (`growthRule.ts`), with no GPU: a kind of work of the many world is
// held to the reference world's times the cubes' ratio, a kind the reference makes none of to none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { growthFailures } from './growthRule.ts'
import type { Work } from './passWork.ts'

const work = (program: string, size: number): Work => ({
  pass: 'pass',
  program,
  kind: 'dispatch',
  calls: 1,
  size,
})

// Mutants: the ratio taken as the many world's count alone (`many * single`), green where it must
// be red on `grown`; a kind absent at the reference skipped, red on `absent`.
test('a kind grows at most as the cubes from the reference world, one it makes none of held to none', () => {
  const reference = [work('kept', 2), work('grown', 1)]
  const many = [work('kept', 12), work('grown', 7), work('absent', 1)]
  assert.deepEqual(growthFailures({ many, reference }, { many: 400, reference: 65 }), [
    "with 400 cubes, pass | grown | dispatch: 7 in 1 calls: past 400 / 65 times 65 cubes' 1",
    "with 400 cubes, pass | absent | dispatch: 1 in 1 calls: past 400 / 65 times 65 cubes' 0",
  ])
})
