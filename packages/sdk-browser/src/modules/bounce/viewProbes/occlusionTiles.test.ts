// The near occlusion of the view probes runs over its own tiles — eight by eight of its texels, each the reduction's pixels a side — that
// hold a surface or have one within a texel of their edge (#1598, `placeWgsl.ts`, `occlusionWgsl.ts`, run in JavaScript by `shaderRun`):
// what the temporal pass reads of it this image is the texel a pixel picks among the four round it and the three by three round that one,
// of lit cells, and the first of the four where it picks none. A view of nothing runs none of it; a full view runs every tile, each a
// workgroup of eight by eight texels as the whole image's dispatch ran them, as many threads that work as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { placeShader } from './placeWgsl.ts'
import { occlusionShader } from './occlusionWgsl.ts'
import { kernelShapeOf } from './kernels.ts'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'

/** An image of 64 × 32 pixels in probe tiles of 16: a grid of four by two. */
const sp = { size: [64, 32, 16, 0], grid: [4, 2, 2, 4], counts: [0, 8, 0, 8], mode: [0, 0, 0, 0] }

/** The occlusion tiles the placement lists over an image of depths `depthAt`, the occlusion reduced by `downsample`: `x,y` each. */
function listed(depthAt: (x: number, y: number) => number, downsample = 1) {
  const nearest = (cell: number[], level: number) => {
    const side = 1 << level
    let most = 0
    for (let y = cell[1]! * side; y < Math.min((cell[1]! + 1) * side, 32); y++)
      for (let x = cell[0]! * side; x < Math.min((cell[0]! + 1) * side, 64); x++)
        most = Math.max(most, depthAt(x, y))
    return most
  }
  const occlusionTiles = { x: 0, y: 0, one: 1, count: 0, entries: [] as number[] }
  const { spListOcclusionTiles } = shaderRun<{ spListOcclusionTiles: (tile: number[]) => void }>(
    placeShader([4, 2], 1, downsample),
    ['spListOcclusionTiles'],
    { sp, occlusionTiles, hizCellNearest: nearest, hizLevelCount: () => 6 },
  )
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) spListOcclusionTiles([x, y])
  return occlusionTiles.entries
    .slice(0, occlusionTiles.count)
    .map((entry) => `${entry & 0xffff},${entry >>> 16}`)
}

test('in a view of nothing no tile of the occlusion is listed', () => {
  for (const downsample of [1, 2])
    assert.deepEqual(
      listed(() => 0, downsample),
      [],
    )
})

test('a full view lists every tile of the occlusion once, a workgroup of eight by eight texels each, as the whole image ran them', () => {
  for (const downsample of [1, 2]) {
    const tiles = listed(() => 0.5, downsample)
    const across = Math.ceil(64 / downsample / 8),
      down = Math.ceil(32 / downsample / 8)
    assert.equal(tiles.length, across * down, `at a reduction of ${downsample}`)
    assert.equal(new Set(tiles).size, tiles.length, 'each once')
  }
})

test('a single pixel of geometry in a corner of a tile, or of the texel round its edge, lists the tile', () => {
  // The tile (1, 1) of the occlusion at full size: pixels 8 to 15 a side; its border, 7 and 16.
  assert.ok(listed((x, y) => (x === 15 && y === 15 ? 0.5 : 0)).includes('1,1'), 'its own corner')
  assert.ok(
    listed((x, y) => (x === 16 && y === 7 ? 0.5 : 0)).includes('1,1'),
    'the corner of its border',
  )
  assert.ok(!listed((x, y) => (x === 24 && y === 0 ? 0.5 : 0)).includes('1,1'), 'a pixel far off')
  // At a reduction of two, the tile (0, 0) is 16 pixels a side, its border a texel of two pixels: 16 and 17 lie in it.
  assert.ok(listed((x, y) => (x === 17 && y === 0 ? 0.5 : 0), 2).includes('0,0'))
})

test('a workgroup of the near occlusion is a tile of the list, its texels its threads, none past the list’s end', () => {
  const shape = kernelShapeOf(viewProbeSettings({ viewProbes: 'ultra' })).occlusion
  const occlusionTiles = { x: 2, y: 1, one: 1, count: 2, entries: [3 | (1 << 16), 2] }
  const { spListedOcclusionTile } = shaderRun<{
    spListedOcclusionTile: (group: number[], n: number[]) => number[]
  }>(occlusionShader(shape, [4, 2], 'listed'), ['spListedOcclusionTile'], { sp, occlusionTiles })
  assert.deepEqual(spListedOcclusionTile([0, 0, 0], [2, 1, 1]), [3, 1, 1])
  assert.deepEqual(spListedOcclusionTile([1, 0, 0], [2, 1, 1]), [2, 0, 1])
  assert.equal(spListedOcclusionTile([0, 1, 0], [2, 2, 1])[2], 0)
})
