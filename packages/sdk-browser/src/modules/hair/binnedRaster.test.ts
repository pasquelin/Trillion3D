// The compute raster's tiles: the plan the settings make, the sizes it works over, the binning and compaction on their CPU twin, and the text of
// the programs against the bindings the bind groups hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import { binSegments, compactTiles, type BinSegment } from './binnedRaster.fixture.ts'
import { binnedWgsl } from './binnedWgsl.ts'
import {
  HAIR_LIST_ALL,
  HAIR_LIST_HARDWARE,
  HAIR_LIST_SOFTWARE,
  HAIR_RASTER_DEFAULTS,
  HAIR_RASTER_PARAM_WORDS,
  blankRasterPlan,
  copyRasterPlan,
  hairRasterGeometry,
  hairRasterPlan,
  sameRasterPlan,
  writeHairRasterParams,
} from './rasterModes.ts'
import { HAIR_THREADS_PER_SEGMENT, HAIR_TILE_CHUNK, hairThreadsPerSegment } from './rasterLimits.ts'

const settings = (over: Partial<typeof HAIR_RASTER_DEFAULTS>) => ({
  ...HAIR_RASTER_DEFAULTS,
  ...over,
})

test("the defaults are the reference's and bin the segments into tiles", () => {
  assert.deepEqual(HAIR_RASTER_DEFAULTS, {
    naive: false,
    tileCompaction: false,
    classification: false,
    tileSize: 32,
    maxTiles: 65536,
    numClassifiers: 32,
    numBinners: 32,
    numRasterizers: 256,
    numRasterizersNaive: 256,
  })
  const plan = hairRasterPlan(HAIR_RASTER_DEFAULTS)
  assert.deepEqual(plan, { naive: [], tiles: true, compaction: false, classification: false })
})

test('the plan: naive draws a thread a segment, the classification splits the segments in two', () => {
  assert.deepEqual(hairRasterPlan(settings({ naive: true })).naive, [HAIR_LIST_ALL])
  assert.equal(hairRasterPlan(settings({ naive: true })).tiles, false)
  const split = hairRasterPlan(settings({ classification: true, tileCompaction: true }))
  assert.deepEqual(
    split.naive,
    [HAIR_LIST_HARDWARE],
    'the larger segments by threads, the small ones by tiles',
  )
  assert.ok(split.tiles && split.compaction)
  const both = hairRasterPlan(settings({ classification: true, naive: true, tileCompaction: true }))
  assert.deepEqual(both.naive, [HAIR_LIST_HARDWARE, HAIR_LIST_SOFTWARE])
  assert.ok(!both.tiles && !both.compaction, 'no tile without the tiled raster, so none to compact')
  const plans = [{}, { naive: true }, { classification: true }, { tileCompaction: true }].map((o) =>
    hairRasterPlan(settings(o)),
  )
  for (let a = 0; a < plans.length; a++)
    for (let b = a + 1; b < plans.length; b++)
      assert.ok(!sameRasterPlan(plans[a]!, plans[b]!), 'each plan its own programs')
  assert.ok(sameRasterPlan(copyRasterPlan(both), both), 'a copy picks the same')
})

test("a plan written in place over an image's record follows the settings, keeping its list", () => {
  const into = blankRasterPlan()
  const list = into.naive
  hairRasterPlan(settings({ classification: true, naive: true }), into)
  assert.deepEqual(into.naive, [HAIR_LIST_HARDWARE, HAIR_LIST_SOFTWARE])
  hairRasterPlan(settings({ naive: true }), into)
  assert.deepEqual([into.naive, into.tiles, into.classification], [[HAIR_LIST_ALL], false, false])
  hairRasterPlan(settings({}), into)
  assert.deepEqual(into, { naive: [], tiles: true, compaction: false, classification: false })
  assert.equal(into.naive, list, 'one list, rewritten')
})

test("the geometry holds the settings to the reference's bounds and the device's binding", () => {
  const plan = hairRasterPlan(HAIR_RASTER_DEFAULTS)
  const wide = 1 << 27
  const g = hairRasterGeometry(HAIR_RASTER_DEFAULTS, plan, [1920, 1080], 1000, wide)
  assert.deepEqual([g.tileSize, g.shift, g.cells[0], g.cells[1]], [32, 5, 60, 34])
  assert.equal(g.maxTiles, 65536)
  assert.equal(g.primWords * 4, 65536 * HAIR_TILE_CHUNK * 4)
  assert.equal(g.gridWords, 60 * 34 * (1 + 5 * 32))
  // A tile size is a power of two within 8 to 32; the counts are held to the reference's bounds.
  const odd = hairRasterGeometry(
    settings({ tileSize: 20, maxTiles: 10, numBinners: 999, numRasterizers: 0 }),
    plan,
    [64, 64],
    1,
    wide,
  )
  assert.deepEqual([odd.tileSize, odd.maxTiles, odd.binners, odd.rasterizers], [16, 1024, 256, 1])
  assert.equal(hairRasterGeometry(settings({ tileSize: 1 }), plan, [64, 64], 1, wide).tileSize, 8)
  // A small binding takes the most tiles it holds, and fewer binners than its grid can hold.
  const small = hairRasterGeometry(
    HAIR_RASTER_DEFAULTS,
    plan,
    [1920, 1080],
    1,
    4 * 1024 * HAIR_TILE_CHUNK,
  )
  assert.equal(small.maxTiles, 1024)
  assert.ok(small.gridWords * 4 <= 4 * 1024 * HAIR_TILE_CHUNK)
  // Only the classification keeps a list of the room of the points.
  assert.equal(g.listSize, 1)
  const listed = hairRasterGeometry(
    settings({ classification: true }),
    hairRasterPlan(settings({ classification: true })),
    [64, 64],
    500,
    wide,
  )
  assert.equal(listed.listSize, 500)
  assert.equal(listed.listWords, 502)
})

test("the parameters block holds what the shader's TileParams names, in its order", () => {
  const plan = hairRasterPlan(HAIR_RASTER_DEFAULTS)
  const g = hairRasterGeometry(HAIR_RASTER_DEFAULTS, plan, [1920, 1080], 7, 1 << 27)
  const words = new Uint32Array(HAIR_RASTER_PARAM_WORDS)
  writeHairRasterParams(words, g, plan, [1920, 1080])
  assert.deepEqual([...words], [1920, 1080, 60, 34, 5, 32, 32, 256, 256, 32, 65536, g.listSize])
  const code = binnedWgsl(4, false)
  assert.match(
    code,
    /struct TileParams\{size:vec2u,cells:vec2u,shift:u32,tileSize:u32,binners:u32,rasterizers:u32,rasterizersNaive:u32,classifiers:u32,maxTiles:u32,listSize:u32\}/,
  )
  // Naive draws leave the cells to zero: the clear then has no counter to empty.
  const naive = hairRasterPlan(settings({ naive: true }))
  writeHairRasterParams(words, g, naive, [1920, 1080])
  assert.deepEqual([words[2], words[3]], [0, 0])
})

test('a group shares its threads among the segments of a tile as the reference does, scaled to the chunk', () => {
  // The reference's 1024 threads: 2 up to 512 segments, 3 to 341, ... 8 to 128, 16 to 64, 32 to 32; ours are 256.
  assert.deepEqual(
    [256, 129, 128, 85, 64, 51, 42, 36, 32, 16, 9, 8, 1].map(hairThreadsPerSegment),
    [1, 1, 2, 3, 4, 5, 6, 7, 8, 16, 16, 32, 32],
  )
  for (const count of [1, 7, 31, 100, 256])
    assert.ok(count * hairThreadsPerSegment(count) <= HAIR_TILE_CHUNK)
  const code = binnedWgsl(4, false)
  for (const t of HAIR_THREADS_PER_SEGMENT)
    assert.ok(code.includes(`if(count<=${Math.floor(HAIR_TILE_CHUNK / t)}u){threads=${t}u;}`))
})

/** A pseudo-random generator, so a failure repeats. */
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32

/** Whether every segment landed in each cell it reaches exactly once, and nowhere else, in tiles whose counts match their segments. */
function assertBinned(
  segments: readonly BinSegment[],
  tiles: ReturnType<typeof binSegments>,
  cellCount: number,
) {
  const seen = Array.from({ length: cellCount }, () => [] as number[])
  for (const tile of tiles) {
    assert.ok(tile.count <= HAIR_TILE_CHUNK)
    for (let k = 0; k < tile.count; k++) {
      assert.notEqual(tile.prims[k], undefined, 'a counted slot is written')
      seen[tile.cell]!.push(tile.prims[k]!)
    }
  }
  for (let cell = 0; cell < cellCount; cell++) {
    const want = segments
      .filter((s) => s.cells.includes(cell))
      .map((s) => s.id)
      .sort((a, b) => a - b)
    assert.deepEqual(
      seen[cell]!.sort((a, b) => a - b),
      want,
      `cell ${cell}`,
    )
  }
}

test('the binning puts each segment in each cell it reaches, through batches, binners and chunk edges', () => {
  const random = lcg(7)
  const cellCount = 6
  // Many segments over few cells: a cell reaches several chunks, per binner.
  const segments = Array.from({ length: 1500 }, (_, id): BinSegment => ({
    id,
    cells: [
      ...new Set(
        Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
          Math.floor(random() * cellCount),
        ),
      ),
    ],
  }))
  for (const binners of [1, 2, 3, 7])
    assertBinned(segments, binSegments(segments, cellCount, binners, 1 << 20), cellCount)
  // The edges: a batch that fills a cell's chunk exactly, two of them, and a batch that ends one segment past a chunk.
  for (const length of [255, 256, 257, 511, 512, 513, 768])
    for (const binners of [1, 2]) {
      const same = Array.from({ length }, (_, id): BinSegment => ({ id, cells: [0, 1] }))
      assertBinned(same, binSegments(same, 2, binners, 1 << 20), 2)
    }
})

test('a tile past the room is dropped, with the segments bound for it, and nothing else is lost or misplaced', () => {
  const segments = Array.from({ length: 600 }, (_, id): BinSegment => ({ id, cells: [id % 2] }))
  const tiles = binSegments(segments, 2, 1, 2)
  assert.ok(tiles.length <= 2)
  const seen = new Set<number>()
  for (const tile of tiles)
    for (let k = 0; k < tile.count; k++) {
      assert.equal(tile.prims[k]! % 2, tile.cell, 'a segment is in the cell it reaches')
      assert.ok(!seen.has(tile.prims[k]!), 'once')
      seen.add(tile.prims[k]!)
    }
})

test('the compaction merges the tiles of a cell into full ones without losing a segment', () => {
  const random = lcg(11)
  const segments = Array.from({ length: 2000 }, (_, id): BinSegment => ({
    id,
    cells: [Math.floor(random() * 3)],
  }))
  const tiles = binSegments(segments, 3, 5, 1 << 20)
  const compacted = compactTiles(tiles)
  assertBinned(segments, compacted, 3)
  for (const cell of [0, 1, 2]) {
    const mine = compacted.filter((t) => t.cell === cell)
    mine
      .slice(0, -1)
      .forEach((t) => assert.equal(t.count, HAIR_TILE_CHUNK, 'all but the last are full'))
  }
  assert.ok(compacted.length <= tiles.length, 'never more tiles')
})
