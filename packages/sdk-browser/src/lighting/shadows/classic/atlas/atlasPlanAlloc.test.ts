// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createAtlasPlan, planAtlasIn, type AtlasMap } from './atlasPlan.ts'

// The classic atlas's plan (`planAtlasIn`) writes the tiles in the order they are placed and the ids
// of those left out into lists it holds, by index, each read to its count and never shortened —
// where the order was cut to the tiles asked, which gives its store back once their count drops by
// half (a camera turning from many local lights to few), and the tiles left out were emptied by
// `length = 0`, which gives it back, then pushed, a store made again at every plan an overflowing
// budget left tiles out of. Measured as the optimiser compiles it, escape analysis off, on a process
// of its own (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes
// at least.

/** Forty tiles of a page's side, one a map. */
const maps: AtlasMap[] = Array.from({ length: 40 }, (_, mapId) => ({ mapId, mip: 0, side: 128 }))
/** One atlas that holds every tile; one that holds four. */
const roomy = { side: 1024, pages: 1 },
  tight = { side: 256, pages: 1 }

test('a plan of forty tiles, then ten, then forty again, writes its order from the first entry and keeps it whole; one past its budget lists the tiles left out to their count', () => {
  const held = createAtlasPlan()
  planAtlasIn(maps, 40, 40, roomy, held)
  assert.deepEqual([held.placed, held.leftCount, held.order.length], [40, 0, 40])
  planAtlasIn(maps, 10, 40, roomy, held)
  assert.deepEqual([held.placed, held.order.length], [10, 40], 'the order kept whole')
  assert.deepEqual(
    held.order.slice(0, 10).map((map) => map.mapId),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  )
  planAtlasIn(maps, 10, 40, tight, held)
  assert.deepEqual([held.placed, held.leftCount], [4, 6])
  assert.deepEqual(held.left.slice(0, held.leftCount), [4, 5, 6, 7, 8, 9])
  planAtlasIn(maps, 40, 40, tight, held)
  assert.deepEqual([held.placed, held.leftCount, held.left.length], [4, 36, 36])
  planAtlasIn(maps, 10, 40, tight, held)
  assert.deepEqual(
    [held.leftCount, held.left.length],
    [6, 36],
    'the list of tiles left out kept whole',
  )
})

test('a plan whose tiles swing from forty to ten and back allocates nothing', () => {
  const held = createAtlasPlan()
  planAtlasIn(maps, 40, 40, roomy, held)
  let other = 0
  const bytes = grown(
    (i) => {
      const count = i % 2 === 0 ? 40 : 10
      if (planAtlasIn(maps, count, 40, roomy, held).placed !== count) other++
    },
    [planAtlasIn],
  )
  assert.equal(other, 0, 'every tile placed')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})

test('a plan past its budget, its tiles swinging, that leaves tiles out at every plan allocates nothing', () => {
  const held = createAtlasPlan()
  planAtlasIn(maps, 40, 40, tight, held)
  let other = 0
  const bytes = grown(
    (i) => {
      const count = i % 2 === 0 ? 40 : 10
      if (planAtlasIn(maps, count, 40, tight, held).leftCount !== count - 4) other++
    },
    [planAtlasIn],
  )
  assert.equal(other, 0, 'four tiles placed, the rest left out')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
