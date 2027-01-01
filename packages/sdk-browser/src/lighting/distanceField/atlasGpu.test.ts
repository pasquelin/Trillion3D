// How deep the brick atlas is made for the bricks held: what it takes of the GPU's memory.
import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasDepth } from './atlasGpu.ts'

/** 16 × 16 bricks a layer: 256. */
const budget = { sizeXY: 16 }
const depthOf = (layers: number) => atlasDepth(layers * 256, budget)

test('the atlas grows by four layers of bricks, never to twice what it holds', () => {
  assert.deepEqual([1, 2, 3, 4].map(depthOf), [1, 2, 4, 4])
  assert.deepEqual(
    [5, 8, 9, 13, 17, 20, 21, 32, 33].map(depthOf),
    [8, 8, 12, 16, 20, 20, 24, 32, 36],
  )
  assert.equal(atlasDepth(16 * 256 + 1, budget), 20, 'one brick past sixteen layers')
  assert.equal(atlasDepth(0, budget), 1, 'a texture stands before the first brick')
})
