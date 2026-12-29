// The fog behind thin water is drawn only over the listed tiles that see the sky (#1819): one pixel with no surface keeps its tile, a tile whose
// every pixel has a bed, where the fog leaves all of them, is drawn over no area, unless the beds take a fog too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WATER_TILE_PIXELS as SIDE } from './waterLayout.ts'
import { waterTileKernels } from './passes/waterTileWgsl.ts'
import { waterFogCopyShader, WATER_SKY_TILE_ENTRY } from './passes/waterFogCopyWgsl.ts'

/** 40 tiles across: the last ones of a row past the first word of the mask. */
const ACROSS = 40,
  TILES = [ACROSS, 2, ACROSS * SIDE, 2 * SIDE]
type At = [number, number]
/** The first of the tiles that may hold water: the marks run from there. */
const FIRST: At = [30, 1]

/** The mask of the tiles once \`csWaterMark\` ran over \`tile\`, the scene's depth and the water's at its pixels from \`behind\` and \`water\`. */
function marked(tile: At, behind: (x: number, y: number) => number, water: number) {
  const tileMask = new Uint32Array(6),
    waterDepthTexture = {}
  let others: (() => void) | undefined
  const { csWaterMark } = shaderRun<{
    csWaterMark: (id: number[], group: number[], lane: number) => void
  }>(waterTileKernels(false), ['csWaterMark'], {
    ...{ tileMask, waterDepthTexture, opaqueDepth: {}, tileHolds: 9 },
    water: { tiles: TILES, filters: [0, 0, 0, 0], marked: [...FIRST, ACROSS, 2] },
    textureLoad: (of: object, [x, y]: At) => {
      const depth = behind(x % SIDE, y % SIDE)
      return of === waterDepthTexture ? Math.max(water, depth) : depth
    },
    // The first thread stops at its first barrier while the others run whole.
    workgroupBarrier: () => {
      const run = others
      others = undefined
      run?.()
    },
  })
  const thread = (lane: number) =>
    csWaterMark(
      [
        (tile[0] - FIRST[0]) * SIDE + (lane % SIDE),
        (tile[1] - FIRST[1]) * SIDE + Math.floor(lane / SIDE),
        0,
      ],
      [tile[0] - FIRST[0], tile[1] - FIRST[1], 0],
      lane,
    )
  others = () => {
    for (let lane = 1; lane < SIDE * SIDE; lane++) thread(lane)
  }
  thread(0)
  return tileMask
}

/** The corners the fog's draw gives the listed tile \`tile\` under the mask \`tileMask\`, \`beds\` whether the beds take a fog. */
function corners([x, y]: At, tileMask: Uint32Array, beds = 0) {
  const run = shaderRun<Record<string, (v: number, i: number) => number[]>>(
    waterFogCopyShader(false),
    [WATER_SKY_TILE_ENTRY],
    { water: { tiles: TILES, fogs: [1, beds, 0, 1] }, waterTiles: [x | (y << 16)], tileMask },
  )
  return Array.from({ length: 6 }, (_, v) => run[WATER_SKY_TILE_ENTRY]!(v, 0).slice(0, 2))
}
const drawn = (at: number[][]) => new Set(at.map(String)).size > 1

const BED = 0.2,
  WATER = 0.4
const TILE: At = [37, 1]

test('a tile whose every pixel has a bed behind the water is drawn over no area', () => {
  const mask = marked(TILE, () => BED, WATER)
  const at = TILE[1] * ACROSS + TILE[0]
  assert.equal(mask[at >> 5]! >>> (at & 31), 1, 'it holds water')
  assert.equal(drawn(corners(TILE, mask)), false)
  assert.equal(drawn(corners(TILE, mask, 1)), true, 'the fog of the beds covers it')
})

test('a tile at the edge of a bed is drawn whole, for one pixel with no surface, under the water or beside it', () => {
  const edge = marked(TILE, (x, y) => (x === 7 && y === 7 ? 0 : BED), WATER)
  const whole = corners(TILE, edge)
  assert.equal(drawn(whole), true)
  assert.deepEqual(whole, corners(TILE, edge, 1), 'the tile’s own corners')
  const beside = marked(TILE, (x) => (x === 0 ? 0 : 0.6), WATER)
  assert.equal(drawn(corners(TILE, beside)), true)
  assert.equal(drawn(corners([36, 1], edge)), false, 'its neighbour is not')
})

test('a tile with no water is not listed, whatever lies behind it', () => {
  assert.deepEqual([...marked(TILE, (x) => (x ? BED : 0), 0)], [0, 0, 0, 0, 0, 0])
})
