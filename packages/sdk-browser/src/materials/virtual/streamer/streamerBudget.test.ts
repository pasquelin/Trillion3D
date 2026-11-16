// The tile pass stops copying once its millisecond budget is spent and defers the rest to the
// next pass, most looked-at first; a barrier lifts the budget; the worst budgeted pass is kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dictionaries } from '../../../../../math/src/fastProperties.fixture.ts'
import { COPY_MS, FOLLOW_MS, streamer } from './streamer.fixture.ts'

test('a pass copies until its millisecond budget is spent, then defers the rest to the next passes', async () => {
  const { textures, feed, copies } = streamer(1.5 * COPY_MS)
  assert.equal(textures.metrics().textureUploadPeakMs, null, 'no pass yet: unmeasured')
  await feed()
  // First pass: the levels are not decoded yet, nothing is copied, the reads are launched.
  assert.deepEqual(textures.pump(1), { served: 0, pending: 5 })
  await textures.settled()
  await feed()
  // One copy fits under the budget, the second closes it: two served, three deferred.
  assert.deepEqual(textures.pump(2), { served: 2, pending: 3 })
  assert.equal(copies(), 2)
  const metrics = textures.metrics()
  assert.equal(metrics.textureTilesDeferred, 3)
  assert.equal(metrics.textureTilesPending, 3)
  assert.equal(
    metrics.textureUploadPeakMs,
    2 * COPY_MS + FOLLOW_MS,
    'the peak is the pass that was measured, the follow of the landed tiles included',
  )
  assert.equal(metrics.textureUploadMs, 2 * COPY_MS + FOLLOW_MS)
  // No fresh feedback: the deferred tiles are served from the backlog, budget after budget.
  assert.deepEqual(textures.pump(3), { served: 2, pending: 1 })
  assert.deepEqual(textures.pump(4), { served: 1, pending: 0 })
  assert.equal(textures.metrics().textureTilesDeferred, 0)
  assert.equal(copies(), 5)
  // The served tiles every seat reads in the residency's tally; the seat, its counters and the
  // tally plain data, never accessors, which made each a dictionary the pump wrote each pass.
  assert.equal(textures.metrics().textureTilesServed, 5)
  assert.equal(textures.residency.tally.served, 5)
  const { counters, residency } = textures
  assert.deepEqual(dictionaries({ textures, counters, tally: residency.tally }), [])
  // Nothing named, nothing deferred: the pass does no work and costs nothing measurable.
  assert.deepEqual(textures.pump(5), { served: 0, pending: 0 })
  assert.equal(textures.counters.worked, false)
  assert.equal(textures.metrics().textureUploadMs, null)
})

test('a zero budget still lands one tile per pass, and a barrier lifts the budget without moving the peak', async () => {
  const { textures, feed, copies } = streamer(0)
  await feed()
  textures.pump(1)
  await textures.settled()
  await feed()
  assert.deepEqual(textures.pump(2), { served: 1, pending: 4 })
  const peak = textures.metrics().textureUploadPeakMs
  assert.deepEqual(textures.pump(3, true), { served: 4, pending: 0 })
  assert.equal(copies(), 5)
  assert.equal(textures.metrics().textureUploadPeakMs, peak, 'an unbounded pass is not a frame')
  assert.equal(textures.metrics().textureUploadMs, null, 'nor is it a last pass')
})
