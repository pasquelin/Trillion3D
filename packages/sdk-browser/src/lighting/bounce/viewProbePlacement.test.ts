// The probes' grid counts every tile of the image, the last partial row and column included.

import test from 'node:test'
import assert from 'node:assert/strict'
import { geometryOfTile } from './screen/viewProbeLayout.ts'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'

test('the tiles are rounded up: the last partial tile row or column is one, an odd image size included', () => {
  const settings = viewProbeSettings()
  // 1100 / 16 = 68.75: the 69th tile, partial, is a tile (rounded down it would have no adaptive sample).
  assert.equal(geometryOfTile(1920, 1100, 16, settings).tilesY, 69)
  // The odd size of a render zone halved, 2056 × 1147: 129 by 72 tiles, none lost.
  const odd = geometryOfTile(2056, 1147, 16, settings)
  assert.deepEqual([odd.tilesX, odd.tilesY], [129, 72])
})
