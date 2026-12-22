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

/** The words the projection's own text writes of a view `width` × `height` in a buffer of `held` tiles, each group's lanes noting
 *  their pixels of the view, then all past the barrier: `sun(x, y, k)` is the share the sun `k` keeps and whether it was blocked. */
const projectedWords = (
  width: number,
  height: number,
  suns: number,
  sun: (x: number, y: number, k: number) => { share: number; blocked: boolean },
  held = 1024,
) => {
  const words = Array.from({ length: held }, () => [0, 0])
  for (let ty = 0; ty < Math.ceil(height / DENOISE_GROUP); ty++)
    for (let tx = 0; tx < Math.ceil(width / DENOISE_GROUP); tx++) {
      const run = shaderRun<{
        pagedShadowTilesAsked: () => boolean
        pagedShadowTileNote: (k: number, share: number, blocked: boolean) => void
        pagedShadowTileStore: (tile: number[], lane: number) => void
      }>(
        pagedShadowSunsEntryWgsl(),
        ['pagedShadowTilesAsked', 'pagedShadowTileNote', 'pagedShadowTileStore'],
        {
          pagedShadowSunTiles: words,
          pagedShadowView: { projectionRect: [0, 0, width, height] },
          pagedShadowTileLit: 0,
          pagedShadowTileBlocked: 0,
          workgroupBarrier: () => {},
        },
      )
      if (!run.pagedShadowTilesAsked()) continue
      const lanes = Array.from({ length: DENOISE_GROUP ** 2 }, (_, lane) => lane)
      for (const lane of lanes) {
        const x = tx * DENOISE_GROUP + (lane % DENOISE_GROUP)
        const y = ty * DENOISE_GROUP + Math.floor(lane / DENOISE_GROUP)
        if (x >= width || y >= height) continue
        for (let k = 0; k < suns; k++) {
          const { share, blocked } = sun(x, y, k)
          run.pagedShadowTileNote(k, share, blocked)
        }
      }
      for (const lane of lanes) run.pagedShadowTileStore([tx, ty], lane)
    }
  return words
}

test('the words the projection writes are the bits of the mask it writes, tile for tile and sun for sun', () => {
  // A view of 37 × 21: 5 × 3 tiles, the last column and row cut. The first sun's edge leans; the second sun is dark but for a
  // corner, and one pixel of a tile it lights keeps a part of its light.
  const [W, H, SUNS] = [37, 21, 2]
  const share = (x: number, y: number, k: number) => {
    if (k === 0) return Math.max(0, Math.min(1, (x - y - 6) / 4))
    if (x === 33 && y === 2) return 0.5
    return x >= 24 && y < 8 ? 1 : 0
  }
  const words = projectedWords(W, H, SUNS, (x, y, k) => ({
    share: share(x, y, k),
    blocked: share(x, y, k) < 1,
  }))
  const { dnBits } = shaderRun<{ dnBits: (p: number[]) => number[] }>(
    pagedShadowDenoiseTilesWgsl('sun'),
    ['dnBits'],
    {
      dn: { rect: [0, 0, W, H], extra: [SUNS, 0, 0, 0] },
      dnSrc: { load: ([x, y]: number[], layer: number) => [share(x!, y!, layer), 0, 0, 1] },
    },
  )
  const [across, down] = [5, 3]
  const mask = Array.from({ length: across * down }, () => [0, 0])
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = Math.floor(y / DENOISE_GROUP) * across + Math.floor(x / DENOISE_GROUP)
      dnBits([x, y]).forEach((bits, i) => (mask[at]![i]! |= bits))
    }
  assert.deepEqual(words.slice(0, across * down), mask)
  assert.ok(new Set(mask.map(String)).size > 4, 'tiles of many kinds')
  assert.ok(
    words.slice(across * down).every(([lit, blocked]) => lit === 0 && blocked === 0),
    'no word past the view’s tiles',
  )
})

test('a pixel blocked with no light lost to it, or dark with no occluder, is told as it is', () => {
  const words = (share: number, blocked: boolean) =>
    projectedWords(8, 8, 1, () => ({ share, blocked }))[0]
  assert.deepEqual(words(0, false), [0, 0])
  assert.deepEqual(words(0, true), [0, 1])
  assert.deepEqual(words(0.01, false), [1, 0])
  assert.deepEqual(words(0.01, true), [1, 1])
})

test('a frame of no penumbra, whose words are a stand-in of one tile, notes none and waits at no barrier', () => {
  assert.deepEqual(
    projectedWords(64, 64, 1, () => ({ share: 0.5, blocked: true }), 1),
    [[0, 0]],
  )
  const entry = pagedShadowSunsEntryWgsl()
  assert.match(entry, /if\(tiled\)\{pagedShadowTileNote\(/)
  assert.match(entry, /if\(tiled\)\{pagedShadowTileStore\(/)
})
