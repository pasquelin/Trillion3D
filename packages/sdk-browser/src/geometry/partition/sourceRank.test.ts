// A loose cell waiting to load ranks by its distance over its grid's range (`sourceRank.ts`): on a
// grid that lies flat, the distance on the ground, the one its cells are wished by. Seen from high
// above, in 3D every cell below past the range tied at the most and the one under the view loaded
// after one ahead of it — a near cell flown over late, its HLOD actor drawn there meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingSource } from './source.ts'
import type { LoadingCell } from './loadOrder.ts'

/** The rank of the cell streaming by `bounds` on an HLOD 0 grid of 512 m that lies `flat` or not,
 *  seen by a view 600 m above the origin looking along `-z`. */
function rankAbove(bounds: readonly number[], flat: boolean) {
  const grid = { range: 512, level: 0, main: false, flat }
  const source = createStreamingSource(resolveWorldStreaming({}), {
    scheme: 'hashSet',
    hlod: { grids: [grid] },
  })
  source.set([0, 600, 0], [0, 0, -1])
  const out: LoadingCell = { key: 0, extent: 0, level: 0, priority: 0, distance: 0, raw: 0 }
  return source.ranked(bounds, 0, grid.range, out, grid).distance
}

test('a view high above a flat grid ranks the cell under it first, as it wishes it, on the ground', () => {
  // Blocks 60 m high: one under the view, one 395 m ahead.
  const under = [-5, 0, -5, 5, 60, 5],
    ahead = [-5, 0, -405, 5, 60, -395]
  assert.equal(rankAbove(under, true), 0, 'under the view: no distance on the ground')
  assert.ok(rankAbove(under, true) < rankAbove(ahead, true), 'the cell under the view first')
  // A grid that does not lie flat is wished in 3D, and ranked so: both past the range, the one
  // ahead first by the view's axis.
  assert.ok(rankAbove(ahead, false) < rankAbove(under, false))
})
