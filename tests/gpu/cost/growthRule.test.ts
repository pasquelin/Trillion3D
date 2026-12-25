// The cost proof's rule of growth (`growthRule.ts`), with no GPU: a kind of work of the many world is
// held to the base world's times the cubes' ratio, a kind the base world makes none of to none.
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

// Mutants: the ratio taken as the many world's count alone (`more * single`), green where it must
// be red on `grown`; a kind absent at the base world skipped, red on `absent`.
test('a kind grows at most as the cubes from the base world, one it makes none of held to none', () => {
  const base = [work('kept', 2), work('grown', 1)]
  const more = [work('kept', 12), work('grown', 7), work('absent', 1)]
  assert.deepEqual(growthFailures({ more, base }, { more: 400, base: 65 }), [
    "with 400 cubes, pass | grown | dispatch: 7 in 1 calls: past 400 / 65 times 65 cubes' 1",
    "with 400 cubes, pass | absent | dispatch: 1 in 1 calls: past 400 / 65 times 65 cubes' 0",
  ])
})

// Mutants: a kind named as opened held to nothing (`most` unread in the test), green on `open`; the exception given to a kind the
// base world makes, green on `grown`.
test('a mechanism the larger world opens is held to its own most, and only where the base makes none of it', () => {
  const base = [work('grown', 1)]
  const opened = [
    { program: 'tree leaves', most: 4 },
    { program: 'grown', most: 1000 },
  ]
  const at = (...more: Work[]) => growthFailures({ more, base }, { more: 65, base: 1 }, opened)
  assert.deepEqual(at(work('the tree leaves', 4), work('grown', 65)), [])
  assert.deepEqual(at(work('the tree leaves', 5), work('grown', 66)), [
    "with 65 cubes, pass | the tree leaves | dispatch: 5 in 1 calls: past 65 / 1 times 1 cubes' 0, or the 4 it opens at",
    "with 65 cubes, pass | grown | dispatch: 66 in 1 calls: past 65 / 1 times 1 cubes' 1",
  ])
})
