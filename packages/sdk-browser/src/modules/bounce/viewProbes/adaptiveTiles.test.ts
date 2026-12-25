// The adaptive placement runs over the tiles whose samples may stand on a surface, not over every tile of the grid (#1598,
// `placeWgsl.ts`, run in JavaScript by `shaderRun`): the uniform placement lists each tile whose samples' pixels — its own,
// moved by the tile's jitter — hold a depth that is not the background, read from the nearest bound of the depth pyramid
// (`hizCellNearest`), and `adaptiveMark`, `adaptiveSpawn` and `adaptiveWrite` run a thread a sample of a listed tile. A tile with a
// single pixel of geometry, in a corner of its samples' pixels, is listed: no adaptive probe is lost. A view of nothing lists none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { adaptiveShader, placeShader } from './placeWgsl.ts'

const PLACE = placeShader([4, 2])
/** An image of 64 × 32 pixels in tiles of 16: a grid of four by two. */
const sp = { size: [64, 32, 16, 0], grid: [4, 2, 2, 4], counts: [0, 8, 0, 8], mode: [0, 0, 0, 0] }
const LEVELS = 6

/** Whether each tile of the grid holds content, an image of `width` × `height` depths `depthAt` and a tile jitter `jitter`: the pyramid's nearest bound
 *  of a cell the greatest depth of its pixels (reverse-Z, the background zero). */
function contentOf(
  depthAt: (x: number, y: number) => number,
  jitter = [0, 0],
  [width, height] = [64, 32],
) {
  const nearest = (cell: number[], level: number) => {
    const side = 1 << level
    const size = [Math.ceil(width / side), Math.ceil(height / side)]
    const [cx, cy] = [Math.min(cell[0]!, size[0]! - 1), Math.min(cell[1]!, size[1]! - 1)]
    let most = 0
    for (let y = cy * side; y < Math.min((cy + 1) * side, height); y++)
      for (let x = cx * side; x < Math.min((cx + 1) * side, width); x++)
        most = Math.max(most, depthAt(x, y))
    return most
  }
  const { spTileHasContent } = shaderRun<{ spTileHasContent: (tile: number[]) => boolean }>(
    PLACE,
    ['spTileHasContent'],
    {
      sp: { ...sp, size: [width, height, 16, 0] },
      spTileJitter: () => jitter,
      hizCellNearest: nearest,
      hizLevelCount: () => LEVELS,
    },
  )
  const tiles: string[] = []
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 4; x++) if (spTileHasContent([x, y])) tiles.push(`${x},${y}`)
  return tiles
}

test('in a view of nothing no tile is listed for the adaptive placement', () => {
  assert.deepEqual(
    contentOf(() => 0),
    [],
  )
})

test('a tile with a single pixel of geometry in a corner is listed, and only it', () => {
  // The last pixel of tile (2, 1), its bottom right corner.
  assert.deepEqual(
    contentOf((x, y) => (x === 47 && y === 31 ? 0.5 : 0)),
    ['2,1'],
  )
  // The first pixel of tile (1, 0), its top left corner.
  assert.deepEqual(
    contentOf((x, y) => (x === 16 && y === 0 ? 0.5 : 0)),
    ['1,0'],
  )
})

test("a tile's samples are its pixels moved by the jitter: a pixel past its corner in the next tile lists it", () => {
  // Jittered by (5, 3), tile (1, 0)'s samples stand on pixels 21 to 36 along x, 3 to 18 along y: pixel (36, 18), of tile (2, 1),
  // is its last corner, and lists it. The pyramid's cells are the tile's side, not the jitter's: the cell that holds the pixel
  // (32 to 47, 16 to 31) lists the three other tiles whose samples meet it too — more work, never a sample lost —, and no other.
  assert.deepEqual(
    contentOf((x, y) => (x === 36 && y === 18 ? 0.5 : 0), [5, 3]),
    ['1,0', '2,0', '1,1', '2,1'],
  )
})

test("the last partial tile of an image is listed by its last pixel, the image's own", () => {
  assert.deepEqual(
    contentOf((x, y) => (x === 49 && y === 19 ? 0.5 : 0), [0, 0], [50, 20]),
    ['3,1'],
  )
})

test("a thread of the adaptive placement is a sample of a listed tile, none past the list's end", () => {
  const { spSampleOf } = shaderRun<{
    spSampleOf: (i: number) => { tile: number[]; rank: number; valid: boolean }
  }>(adaptiveShader([4, 2]), ['spSampleOf'], {
    sp,
    contentTiles: { x: 1, y: 1, one: 1, count: 2, entries: [5, 2] },
  })
  const nine = spSampleOf(9)
  assert.deepEqual([nine.tile, nine.rank, nine.valid], [[2, 0], 1, true])
  const three = spSampleOf(3)
  assert.deepEqual([three.tile, three.rank, three.valid], [[1, 1], 3, true])
  assert.equal(spSampleOf(16).valid, false)
})
