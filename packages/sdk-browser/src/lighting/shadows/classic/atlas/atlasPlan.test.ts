import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasBudgetOf, cascadeResolutionIn } from '../../../../modules/shadows/kit.fixture.ts'
import {
  atlasTileAt,
  createAtlasPlan,
  localTileSide,
  tileSide,
  ATLAS_MAP_WORDS,
  ATLAS_TILE_NO_DYNAMIC,
  type AtlasMap,
} from './atlasPlan.ts'
import { planAtlas } from './atlasPlan.fixture.ts'
import { PAGED_SHADOW_PAGE_TEXELS } from '../../pagedShadow/constants.ts'

const tile = (words: Uint32Array, id: number) => {
  const at = atlasTileAt(id)
  return {
    x: words[at]! & 0xffff,
    y: words[at]! >>> 16,
    side: words[at + 1],
    mip: words[at + 2],
    on: words[at + 3],
  }
}

test('a tile holds whole pages', () => {
  assert.equal(tileSide(1), 128)
  assert.equal(tileSide(128), 128)
  assert.equal(tileSide(129), 256)
  assert.equal(localTileSide(4), 1024)
  assert.equal(localTileSide(7), 128)
})

test('tiles are placed along rows, the tallest first, a row as high as its first', () => {
  const plan = planAtlas(
    [
      { mapId: 0, mip: 0, side: 256 },
      { mapId: 1, mip: 3, side: 512 },
      { mapId: 2, mip: 3, side: 512 },
      { mapId: 3, mip: 0, side: 256 },
    ],
    4,
    1024,
  )
  assert.deepEqual(tile(plan.words, 1), { x: 0, y: 0, side: 512, mip: 3, on: 1 })
  assert.deepEqual(tile(plan.words, 2), { x: 512, y: 0, side: 512, mip: 3, on: 1 })
  assert.deepEqual(tile(plan.words, 0), { x: 0, y: 512, side: 256, mip: 0, on: 1 })
  assert.deepEqual(tile(plan.words, 3), { x: 256, y: 512, side: 256, mip: 0, on: 1 })
  assert.equal(plan.width, 1024)
  assert.equal(plan.height, 768)
  assert.equal(plan.placed, 4)
})

test('a map with no room opens another atlas, one too large is left out', () => {
  const plan = planAtlas(
    [
      { mapId: 0, mip: 0, side: 1024 },
      { mapId: 1, mip: 0, side: 1024 },
      { mapId: 2, mip: 0, side: 2048 },
      { mapId: 9, mip: 0, side: 128 },
    ],
    4,
    1024,
  )
  assert.deepEqual(plan.left.slice(0, plan.leftCount).sort(), [2, 9])
  assert.equal(plan.placed, 2)
  assert.equal(plan.pages, 2)
  assert.equal(plan.words[atlasTileAt(0) + 7], 0)
  assert.equal(plan.words[atlasTileAt(1) + 7], 1)
  assert.equal(plan.words[atlasTileAt(1)], 0)
})

test('the tile holds the flag that leaves the movable casters out', () => {
  const plan = planAtlas([{ mapId: 1, mip: 0, side: 128, noDynamic: true }], 2, 1024)
  assert.equal(plan.words[atlasTileAt(1) + 4], ATLAS_TILE_NO_DYNAMIC)
  assert.equal(plan.words[atlasTileAt(0) + 4], 0)
  assert.equal(plan.words.length, 2 * ATLAS_MAP_WORDS)
})

test('the tile holds the depth bias of its map as three floats', () => {
  const bias = { constant: 0.25, slope: 1.5, maxSlope: 1 }
  const plan = planAtlas([{ mapId: 0, mip: 0, side: 128, bias }], 2, 1024)
  const floats = new Float32Array(plan.words.buffer)
  const at = atlasTileAt(0)
  assert.deepEqual([floats[at + 8], floats[at + 9], floats[at + 10]], [0.25, 1.5, 1])
  assert.deepEqual([floats[atlasTileAt(1) + 8], floats[atlasTileAt(1) + 10]], [0, 0])
})

test('the atlas side is held to the device and to the memory of every layer, down to the page', () => {
  const atlasBudget = (side: number, megabytes: number, cached: boolean) =>
    atlasBudgetOf(
      side,
      { shadowWholeSceneCacheMb: megabytes, shadowCacheWholeScene: cached },
      { side: 0, pages: 0 },
    )
  // 150 MB for two layers of 32-bit depth: a side of 4434 texels, 4352 to the page.
  assert.deepEqual(atlasBudget(16384, 150, true), { side: 4352, pages: 1 })
  assert.deepEqual(atlasBudget(2048, 150, true), { side: 2048, pages: 4 })
  assert.deepEqual(atlasBudget(16384, 0, true), { side: 128, pages: 1 })
  assert.deepEqual(atlasBudget(16384, 0, false), { side: 16384, pages: Infinity })
})

test('the atlases are no more than the memory affords: the maps past them are left out', () => {
  const maps = [0, 1, 2].map((mapId) => ({ mapId, mip: 0, side: 256 }))
  const plan = planAtlas(maps, 3, 256, 2)
  assert.equal(plan.pages, 2)
  assert.deepEqual(plan.left.slice(0, plan.leftCount), [2])
})

test('every placed tile carries the size of the atlas', () => {
  const plan = planAtlas([{ mapId: 0, mip: 0, side: 256 }], 1, 1024)
  assert.deepEqual([plan.words[atlasTileAt(0) + 5], plan.words[atlasTileAt(0) + 6]], [256, 256])
})

test('cascades are drawn at a resolution their tile fits in the atlas, a page less than its side, never below a page', () => {
  assert.equal(cascadeResolutionIn(4096, 16384), 4096)
  assert.equal(cascadeResolutionIn(4096, 2048), 2048 - PAGED_SHADOW_PAGE_TEXELS)
  assert.equal(cascadeResolutionIn(4096, 64), PAGED_SHADOW_PAGE_TEXELS)
})

test('a plan asked again of the same tiles under the same limits is left as it stands; a tile that moved, or one no more asked, plans it again in its words', () => {
  const held = createAtlasPlan()
  const maps = [
    { mapId: 0, mip: 0, side: 256 },
    { mapId: 1, mip: 0, side: 128, bias: { constant: 0.5, slope: 1, maxSlope: 2 } },
  ]
  const ask = (count = maps.length, limit = 1024) =>
    planAtlas(maps, 2, limit, Infinity, count, held)
  const plan = ask()
  assert.equal(plan, held, 'the held plan, written in place')
  const { words } = plan
  // A mark a plan made again clears: still there while it is asked the same.
  const mark = atlasTileAt(0) + 3
  words[mark] = 7
  assert.equal(ask().words[mark], 7)
  maps[1] = { ...maps[1]!, bias: { constant: 0.5, slope: 1, maxSlope: 3 } }
  assert.equal(ask().words, words, 'in the same words')
  assert.equal(words[mark], 1, 'a bias that moved: planned again')
  words[mark] = 7
  maps[1] = { ...maps[1]!, side: 256 }
  assert.equal(ask().words[atlasTileAt(1) + 1], 256)
  assert.equal(words[mark], 1, 'a side that moved: planned again')
  assert.equal(ask(1).words[atlasTileAt(1) + 3], 0, 'a tile no more asked has none')
  assert.equal(ask().pages, 1)
  assert.equal(ask(2, 256).pages, 2, 'another side: planned again')
})

test('hundreds of tiles are placed the tallest first, of two as tall the lower id, two placed alike in the order asked; a smaller plan after them too', () => {
  const sides = [128, 256, 512, 1024]
  // 1,200 records in a scrambled order (7919 is prime to 1,200), each id twice, its two records told apart by their mip: past the
  // runs a sort orders by insertion, through the merges.
  const maps = Array.from({ length: 1200 }, (_, k) => {
    const mapId = ((k * 7919) % 1200) % 600
    return { mapId, mip: k, side: sides[(mapId * 31) % 4]! }
  })
  const placing = (a: AtlasMap, b: AtlasMap) => b.side - a.side || a.mapId - b.mapId
  const held = createAtlasPlan()
  planAtlas(maps, 600, 8192, Infinity, maps.length, held)
  assert.deepEqual(held.order, [...maps].sort(placing), 'the order of a stable sort')
  planAtlas(maps, 600, 8192, Infinity, 40, held)
  assert.deepEqual(
    held.order.slice(0, 40),
    maps.slice(0, 40).sort(placing),
    'a smaller plan after a larger one, from the first entry',
  )
})
