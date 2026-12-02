// The one backoff of the retries (`backoff.ts`): it doubles from its base up to its cap, spread by a quarter either way, never past the cap.
import test from 'node:test'
import assert from 'node:assert/strict'
import { JITTER, MAX_RETRY_MS, RETRY_MS, backoffMs, ladder } from './backoff.ts'
import * as readBackoff from '../../geometry/cluster/readBackoff.ts'

test('the wait doubles at each refusal in a row up to the cap, at the middle of its spread', () => {
  assert.equal(backoffMs(1, 0.5), RETRY_MS)
  assert.equal(backoffMs(2, 0.5), 2 * RETRY_MS)
  assert.equal(backoffMs(3, 0.5), 4 * RETRY_MS)
  assert.equal(backoffMs(7, 0.5), MAX_RETRY_MS)
  assert.equal(backoffMs(40, 0.5), MAX_RETRY_MS, 'the wait stops doubling')
})

test('the wait is spread by a quarter either way, and never past the cap', () => {
  assert.equal(backoffMs(1, 0), RETRY_MS * (1 - JITTER))
  assert.equal(backoffMs(1, 1), RETRY_MS * (1 + JITTER))
  assert.equal(backoffMs(7, 1), MAX_RETRY_MS, 'the cap holds')
  assert.equal(backoffMs(7, 0), MAX_RETRY_MS * (1 - JITTER))
  const seeded = [0.1, 0.9, 0.4]
  const waits = seeded.map((random) => backoffMs(3, random))
  assert.equal(new Set(waits).size, 3, 'the refusals of one moment do not wait alike')
  for (const wait of waits) assert.ok(wait >= 4 * RETRY_MS * 0.75 && wait <= 4 * RETRY_MS * 1.25)
})

test('the random is drawn when none is given', () => {
  const wait = backoffMs(1)
  assert.ok(wait >= RETRY_MS * 0.75 && wait <= RETRY_MS * 1.25)
})

test('the reads’ longer waits are this backoff from their own base to their own cap: one formula', () => {
  assert.equal(readBackoff.ladder, ladder, 'the reads wait by this ladder')
  assert.equal(backoffMs(3, 0.1), ladder(RETRY_MS, MAX_RETRY_MS, 3, 0.1))
  // The streamer's long waits: 30 s doubling to 2 min, spread by a quarter either way.
  const waits = [1, 2, 3, 4].map((run) => ladder(30_000, 120_000, run, 0))
  assert.deepEqual(waits, [22_500, 45_000, 90_000, 90_000])
  assert.equal(ladder(30_000, 120_000, 3, 1), 120_000, 'never past its cap')
})
