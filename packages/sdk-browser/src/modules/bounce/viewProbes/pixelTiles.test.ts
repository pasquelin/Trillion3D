// The pixels' passes run over the tiles of pixels whose depth showed a surface in this image or one of the two before (#1598,
// `placeWgsl.ts`, `temporalWgsl.ts`, `stochasticWgsl.ts`, run in JavaScript by `shaderRun`). The temporal pass writes the depth,
// the surface and the light a pixel keeps into one of two textures in turn, and the next image's reprojection takes a texel whose
// kept depth is zero for none (`viewProbeHistory.test.ts`): a tile is left out only once both textures hold its zeros, two images
// after its last surface, so no image reads a history the tile kept before. A tile that shows a surface again is run at once, and
// an image whose history is dropped (a cut, a new size) runs every tile and the two after it, whatever the memory held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { placeShader } from './placeWgsl.ts'
import { stochasticShader } from './stochasticWgsl.ts'
import { temporalShader } from './temporalWgsl.ts'

const PLACE = placeShader([4, 2])
const sp = { size: [64, 32, 16, 0], grid: [4, 2, 2, 4], counts: [0, 8, 0, 8], mode: [0, 0, 0, 0] }

/** The memory a tile keeps over `images` (whether each showed a surface), the history kept or not at each: whether each image runs it. */
function runs(images: boolean[], kept: boolean[] = images.map(() => true)) {
  let history = true
  const { spContentKept } = shaderRun<{
    spContentKept: (memory: number, content: boolean) => number
  }>(PLACE, ['spContentKept'], { sp, spFlag: () => history })
  let memory = 0
  return images.map((content, at) => {
    history = kept[at]!
    memory = spContentKept(memory, content)
    return memory !== 0
  })
}

test('a tile is left out only after two images without a surface, both textures of its history then holding zeros', () => {
  assert.deepEqual(runs([true, false, false, false, false]), [true, true, true, false, false])
  assert.deepEqual(
    runs([false, false, false]),
    [false, false, false],
    'a view of nothing runs none',
  )
})

test('a tile that shows a surface again is run from its first image', () => {
  assert.deepEqual(runs([true, false, false, false, true, false]), [
    true,
    true,
    true,
    false,
    true,
    true,
  ])
})

test('an image whose history is dropped runs every tile, and the two after it', () => {
  assert.deepEqual(runs([false, false, false, false, false], [true, false, true, true, true]), [
    false,
    true,
    true,
    true,
    false,
  ])
})

test('a tile of pixels with a single pixel of geometry in a corner shows a surface', () => {
  const pixel = [15, 8]
  const nearest = (cell: number[], level: number) => {
    const side = 1 << level
    const inside = (axis: 0 | 1) => Math.floor(pixel[axis]! / side) === cell[axis]
    return inside(0) && inside(1) ? 0.5 : 0
  }
  const { spDepthIn } = shaderRun<{ spDepthIn: (first: number[], last: number[]) => boolean }>(
    PLACE,
    ['spDepthIn'],
    { sp, hizCellNearest: nearest, hizLevelCount: () => 6 },
  )
  // The tile of pixels (1, 1), 8 to 15 along each axis: its top right corner.
  assert.equal(spDepthIn([8, 8], [15, 15]), true)
  assert.equal(spDepthIn([0, 8], [7, 15]), false)
  assert.equal(spDepthIn([16, 8], [23, 15]), false)
})

test('a workgroup of the temporal pass and of the texel picks is a tile of pixels of the list, none past its end', () => {
  const pixelTiles = { x: 2, y: 1, one: 1, count: 2, entries: [3 | (1 << 16), 7] }
  for (const program of [temporalShader(1, [4, 2], false, 1), stochasticShader([4, 2])]) {
    const { spListedPixelTile } = shaderRun<{
      spListedPixelTile: (group: number[], n: number[]) => number[]
    }>(program, ['spListedPixelTile'], { sp, pixelTiles })
    assert.deepEqual(spListedPixelTile([0, 0, 0], [2, 1, 1]), [3, 1, 1])
    assert.deepEqual(spListedPixelTile([1, 0, 0], [2, 1, 1]), [7, 0, 1])
    assert.equal(spListedPixelTile([0, 1, 0], [2, 2, 1])[2], 0)
  }
})
