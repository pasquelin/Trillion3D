import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileCounters } from './counters.ts'
import type { WebgpuTileAtlas } from './atlas/atlasTypes.ts'

const atlas = (
  pools: { bytes: number; layers: number; resident: number; residentBytes: number }[],
  evictions: number,
  refused: number,
) => ({ pools, evictions, refused }) as unknown as WebgpuTileAtlas

const pool = (bytes: number, layers: number, resident: number, residentBytes: number) => ({
  bytes,
  layers,
  resident,
  residentBytes,
})

test('the totals are each its own field of every pool, and the atlases’ own', () => {
  const metrics = createTileCounters().metrics(
    [
      atlas([pool(1, 10, 100, 1000), pool(2, 20, 200, 2000)], 5, 7),
      atlas([pool(4, 40, 400, 4000)], 50, 70),
    ],
    { liveBytes: 9 },
    'bc',
  )
  assert.equal(metrics.texturePoolBytes, 7)
  assert.equal(metrics.texturePoolLayers, 70)
  assert.equal(metrics.textureTilesResident, 700)
  assert.equal(metrics.textureResidentBytes, 7000)
  assert.equal(metrics.textureTilesEvicted, 55)
  assert.equal(metrics.textureTilesRefused, 77)
  assert.equal(metrics.texturePoolFormat, 'bc')
  assert.equal(metrics.textureLiveBytes, 9)
  assert.equal(metrics.textureLevelReads, null, 'no level reader: unmeasured, never zero')
})

// Float sums depend on their grouping: an atlas's pools first, then the atlases.
test('an atlas’s pools are summed apart, then the atlases', () => {
  const metrics = createTileCounters().metrics(
    [
      atlas([pool(2.5, 2.5, 2.5, 2.5)], 0, 0),
      atlas([pool(1e30, 1e30, 1e30, 1e30), pool(-1e30, -1e30, -1e30, -1e30)], 0, 0),
    ],
    { liveBytes: 0 },
    'bc',
  )
  assert.equal(metrics.texturePoolBytes, 2.5)
  assert.equal(metrics.texturePoolLayers, 2.5)
  assert.equal(metrics.textureTilesResident, 2.5)
  assert.equal(metrics.textureResidentBytes, 2.5)
})

test('no atlas: every total is zero', () => {
  const metrics = createTileCounters().metrics([], { liveBytes: 0 }, 'bc')
  assert.equal(metrics.texturePoolBytes, 0)
  assert.equal(metrics.textureTilesEvicted, 0)
})

test('a read of the metrics makes nothing: one record the counters keep, refilled at each read', () => {
  const counters = createTileCounters()
  const first = counters.metrics([], { liveBytes: 0 }, 'bc')
  counters.requested = 7
  const second = counters.metrics([], { liveBytes: 3 }, 'bc')
  assert.equal(second, first)
  assert.deepEqual([second.textureTilesRequested, second.textureLiveBytes], [7, 3])
})
