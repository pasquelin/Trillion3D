// The shadow mask denoise's tile list (`denoiseTilesWgsl.ts`): the tiles a filter reaches, and the tiles a mask marks — its
// tiles' stats reduced and each tile's mark read through the window of its reach, run in JavaScript (`shaderRun.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowSunsEntryWgsl } from '../projection/projectionEntryWgsl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PN_REACH, pagedShadowPenumbraWgsl } from './penumbraWgsl.ts'
import { depthAt, wallParams } from './denoise.fixture.ts'
import {
  denoiseTileReach,
  pagedShadowDenoiseMarkWgsl,
  pagedShadowDenoiseTilesWgsl,
} from './denoiseTilesWgsl.ts'

test('the tiles a filter reaches: the sum of its probes in whole tiles', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(denoiseTileReach), [0, 1, 1, 2, 4])
})

// The tile list: a 40 x 24 mask (5 x 3 tiles of 8 x 8), its tiles' stats reduced as the tile pass does (every pixel's
// bits ORed), then each tile's mark read through the window of `reach` tiles.
const markedTiles = (
  value: (x: number, y: number, layer: number) => number,
  layers = 1,
  reach = 1,
) => {
  const [W, H] = [40, 24]
  const dn = {
    rect: [0, 0, W, H],
    phase: [1, 0, 0, reach],
    extra: [layers, 0, 0, 0],
  }
  const bits = shaderRun<{ dnBits: (p: number[]) => number[] }>(
    pagedShadowDenoiseTilesWgsl('sun'),
    ['dnBits'],
    {
      dn,
      dnSrc: { load: ([x, y]: number[], layer: number) => [value(x, y, layer), 0, 0, 1] },
    },
  )
  const stats: number[][] = []
  for (let ty = 0; ty < H / 8; ty++)
    for (let tx = 0; tx < W / 8; tx++) {
      let nz = 0
      let nl = 0
      for (let y = ty * 8; y < ty * 8 + 8; y++)
        for (let x = tx * 8; x < tx * 8 + 8; x++) {
          const b = bits.dnBits([x, y])
          nz |= b[0]
          nl |= b[1]
        }
      stats.push([nz, nl])
    }
  const mark = shaderRun<{ dnWindowMarked: (t: number[], d: number) => boolean }>(
    pagedShadowDenoiseMarkWgsl(),
    ['dnWindowMarked'],
    { dn, dnStats: stats },
  )
  const out: string[] = []
  for (let ty = 0; ty < 3; ty++)
    for (let tx = 0; tx < 5; tx++) if (mark.dnWindowMarked([tx, ty], reach)) out.push(`${tx},${ty}`)
  return out
}

test('a mask wholly 0 or wholly 1 marks no tile', () => {
  assert.deepEqual(
    markedTiles(() => 0),
    [],
  )
  assert.deepEqual(
    markedTiles(() => 1),
    [],
  )
  assert.deepEqual(
    markedTiles((_x, _y, l) => l, 2),
    [],
    'one layer lit, one shadowed, each uniform',
  )
})

test('a penumbra pixel marks its tile and the tiles within the reach', () => {
  // One pixel at 0.5 in the tile (2, 1): that tile and its eight neighbours, with a reach of one tile.
  const near = markedTiles((x, y) => (x === 20 && y === 12 ? 0.5 : 1))
  assert.deepEqual(near.sort(), ['1,0', '1,1', '1,2', '2,0', '2,1', '2,2', '3,0', '3,1', '3,2'])
  // The reach 0 marks the tile alone; a hard edge between 0 and 1 is marked too, as the filter blurs it a little.
  assert.deepEqual(
    markedTiles((x, y) => (x === 20 && y === 12 ? 0.5 : 1), 1, 0),
    ['2,1'],
  )
  assert.deepEqual(
    markedTiles((x) => (x < 20 ? 0 : 1), 1, 0),
    ['2,0', '2,1', '2,2'],
  )
  // A penumbra in the second layer marks too.
  assert.deepEqual(
    markedTiles((x, y, l) => (l === 1 && x === 3 && y === 3 ? 0.5 : 1), 2, 0),
    ['0,0'],
  )
})

// The suns' projection writes its tiles' words itself: a share above 0, a pixel an occluder blocks. A shadow laid into the
// mask after it (a body's, a ray traced one) lowers shares the words do not tell of.
test('the penumbra leaves every pixel of a tile the projection’s words leave out as it is, a laid shadow’s too', () => {
  const SIZE = 32
  const TILES = SIZE / DENOISE_GROUP
  const dn = {
    ...wallParams(SIZE, [PN_REACH, 0, 0, 1]),
    extra: [1, 1, 0, 0],
    suns: [[0, 0, 1, 0.1], ...Array.from({ length: 3 }, () => [0, 0, 0, 0])],
  }
  // The projection: a shadow over the first eight columns; a laid one over a block far from it, and across the shadow's edge.
  const projected = (x: number) => (x < 8 ? 0 : 1)
  const laid = (x: number, y: number) =>
    (x >= 20 && x < 30 && y >= 20 && y < 30) || (y < 4 && x < 12) ? 0.25 : 1
  const share = (x: number, y: number) => Math.min(projected(x), laid(x, y))
  const words = Array.from({ length: TILES * TILES }, () => [0, 0])
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const w = words[Math.floor(y / DENOISE_GROUP) * TILES + Math.floor(x / DENOISE_GROUP)]!
      if (projected(x) > 0) w[0] = 1
      if (projected(x) < 1) w[1] = 1
    }
  const mark = shaderRun<{ dnWindowMarked: (t: number[], d: number) => boolean }>(
    pagedShadowDenoiseMarkWgsl(),
    ['dnWindowMarked'],
    { dn, dnStats: words },
  )
  const run = shaderRun<{ pnSoften: (p: number[], layer: number) => number[] }>(
    pagedShadowPenumbraWgsl(),
    ['pnSoften'],
    {
      dn,
      dnDepth: { load: () => depthAt(10) },
      dnNormals: { load: () => [0, 0, 1, 0] },
      dnSrc: {
        load: ([x, y]: number[], layer: number) => [
          layer ? (projected(x!) < 1 ? 25 : -1) : share(x!, y!),
          0,
          0,
          1,
        ],
      },
    },
  )
  let listed = 0
  let softened = 0
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const tile = [Math.floor(x / DENOISE_GROUP), Math.floor(y / DENOISE_GROUP)]
      const changed = run.pnSoften([x, y], 0)[0] !== share(x, y)
      if (mark.dnWindowMarked(tile, 1)) {
        listed++
        if (changed) softened++
      } else assert.ok(!changed, `pixel ${x}, ${y} of a tile left out`)
    }
  assert.ok(softened > 0, 'the shadow’s own edge is softened')
  assert.equal(listed, 2 * DENOISE_GROUP * SIZE, 'the two columns of tiles by the edge')
})

test('only the surfaces’ projection writes its tiles’ words: the strands’ and the water’s run over lists of tiles', () => {
  assert.match(pagedShadowSunsEntryWgsl(), /pagedShadowTileStore\(groupId\.xy,groupIndex\)/)
  for (const input of ['strands', 'water'] as const)
    assert.doesNotMatch(pagedShadowSunsEntryWgsl(false, input), /pagedShadowTile|workgroupBarrier/)
})
