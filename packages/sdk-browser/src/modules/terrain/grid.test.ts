// A terrain's shape: a grain of 16 to 256 quads, 2^n, and nothing else — never resampled —, and
// regions held to the terrain.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkedRegion, spanWithin, terrainGrid } from './grid.ts'
import { samplesOf } from './terrain.fixture.ts'
import { blockHolds } from './samples.ts'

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

test("a span is held to a component's samples or quads, widened by a reach, or misses it", () => {
  const grid = terrainGrid([3, 2], 16, 1),
    out = [0, 0, 0, 0]
  assert.equal(spanWithin(grid, 1, 0, [10, 4, 40, 9], out), true)
  assert.deepEqual(out, [16, 4, 32, 9], "component 1,0's samples 16 to 32")
  assert.equal(spanWithin(grid, 1, 0, [10, 4, 40, 9], out, true), true)
  assert.deepEqual(out, [16, 4, 31, 9], 'its quads 16 to 31')
  assert.equal(spanWithin(grid, 1, 0, [0, 0, 15, 3], out), false, 'samples before its own')
  assert.equal(spanWithin(grid, 1, 0, [0, 0, 15, 3], out, false, 1), true, 'one within reach')
  assert.equal(spanWithin(grid, 0, 0, [16, 0, 16, 0], out), true, 'a shared border sample')
  assert.equal(spanWithin(grid, 0, 0, [16, 0, 16, 0], out, true), false, 'its quads end at 15')
})

test('a block holds a solid quad unless every quad under it is a hole, a hole if one is', () => {
  const data = samplesOf([1, 1], 16)
  assert.deepEqual([blockHolds(data, 0, 0, 4, 0), blockHolds(data, 0, 0, 4, 1)], [true, false])
  data.holes[1 * 16 + 2] = 1
  data.holeCount = 1
  assert.deepEqual([blockHolds(data, 0, 0, 4, 0), blockHolds(data, 0, 0, 4, 1)], [true, true])
  assert.deepEqual([blockHolds(data, 2, 1, 1, 0), blockHolds(data, 2, 1, 1, 1)], [false, true])
  assert.equal(blockHolds(data, 4, 0, 4, 1), false, 'the block beside it')
})
