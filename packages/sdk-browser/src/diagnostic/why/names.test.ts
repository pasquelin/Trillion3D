// The unsettled mask gives each reason one bit of a 32-bit integer (`unsettled.ts`, `1 << index`): a 33rd reason would wrap to
// the first one's bit (`1 << 32` is 1), and the hold would read it as `lost`. The reasons fit the word, each its own bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { UNSETTLED_REASONS } from './names.ts'

// Mutant: a 33rd reason appended to `UNSETTLED_REASONS`, red.
test('every unsettled reason has a bit of its own in one 32-bit word', () => {
  assert.ok(UNSETTLED_REASONS.length <= 32, `${UNSETTLED_REASONS.length} reasons`)
  const bits = new Set(UNSETTLED_REASONS.map((_, index) => 1 << index))
  assert.equal(bits.size, UNSETTLED_REASONS.length)
})
