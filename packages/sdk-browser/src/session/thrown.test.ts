// The engine's one way to say an error it goes on past (`thrown.ts`): reported to the page as an
// uncaught error is, as it was thrown — a refusal named where the engine allocates, never by words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { memoryRefusal } from '../../../sdk-core/src/contracts/allocation.ts'
import { reportUncaught } from './thrown.ts'
import { reportsIn } from './thrown.fixture.ts'

test("an error is reported as it was thrown: the engine's refusal, a page's own words", (t) => {
  const { reported, said } = reportsIn(t)
  const refused = memoryRefusal('A table of 8 Float32Array entries (resized)', 32)
  reportUncaught('A frame failed; the next one draws again', refused)
  const own = new RangeError('Array buffer allocation failed')
  reportUncaught('A handler threw', own)
  assert.deepEqual(reported, [refused, own], "a page's RangeError stays the page's")
  assert.equal(said(), 2, 'both said on the console')
})
