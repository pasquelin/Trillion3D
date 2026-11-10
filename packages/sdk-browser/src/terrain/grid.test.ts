// A terrain's shape: a grain of 16 to 256 quads, 2^n, and nothing else — never resampled —, and
// regions held to the terrain.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkedRegion, terrainGrid } from './grid.ts'

test('a grain other than 16, 32, 64, 128 or 256 is TERRAIN_GRAIN, by its stable code', () => {
  for (const grain of [16, 32, 64, 128, 256]) {
    const grid = terrainGrid([2, 3], grain, 0.5)
    assert.equal(grid.levels, Math.log2(grain) + 1)
    assert.equal(grid.samplesX, 2 * grain + 1)
    assert.equal(grid.samplesZ, 3 * grain + 1)
  }
  for (const grain of [0, 8, 15, 48, 63, 512, 1.5, NaN])
    assert.throws(() => terrainGrid([1, 1], grain, 1), { code: 'TERRAIN_GRAIN' })
})

test('components and quad are refused by name when they are no shape', () => {
  for (const components of [[0, 1], [1, -1], [1.5, 1], [1]] as [number, number][])
    assert.throws(() => terrainGrid(components, 16, 1), { code: 'INVALID_TERRAIN' })
  for (const quad of [0, -1, Infinity, NaN])
    assert.throws(() => terrainGrid([1, 1], 16, quad), { code: 'INVALID_TERRAIN' })
})

test('a region is held to the terrain and to its values', () => {
  const region = { x: 1, z: 2, width: 3, depth: 4 }
  assert.equal(checkedRegion(region, 4, 6, 'heights', { length: 12, stride: 1 }), region)
  assert.throws(() => checkedRegion(region, 3, 6, 'heights'), { code: 'INVALID_TERRAIN' })
  assert.throws(() => checkedRegion(region, 4, 5, 'heights'), { code: 'INVALID_TERRAIN' })
  assert.throws(() => checkedRegion({ ...region, x: -1 }, 9, 9, 'heights'), {
    code: 'INVALID_TERRAIN',
  })
  assert.throws(() => checkedRegion(region, 4, 6, 'offsets', { length: 12, stride: 2 }), {
    code: 'INVALID_TERRAIN',
  })
})
