// What the pages the waves carry allocate an image, on each path they take: no number is boxed for
// a page's box — a boxed number holds at least its double —, whether the poses hold or move, and a
// plan found again at every image makes no room again for what its groups hold. The poses are
// those `join` draws at 0, scaled and moved, neither turned nor sheared: the bounds hold for them.
// Under some poses turned and sheared, numbers are boxed a page, in develop as here: these tests do
// not bound them. The heap is read over a hundred images a round, after the fixture's warm ones,
// the least of its rounds: few enough that no collection falls inside one and hides what they
// allocate. The room a plan makes is buffers, read apart from the heap over a hundred images after
// a hundred.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { gcOf, leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { updateWavePages } from './wavePages.ts'
import { join, pagesOf, seaOf } from './wavePagesSea.fixture.ts'

/** The bytes of a number's double: what a boxed one holds at least. */
const NUMBER = Float64Array.BYTES_PER_ELEMENT

/** Two placements, posed alike (every draw at 0), of one list of `pages` pages, every record
 *  written anew (`frame.dirty`): each image bounds every page again. The sea, and an image. */
function written(pages: number) {
  const sea = seaOf(lcgRandom(5), 0)
  sea.lists[0] = pagesOf(pages, 8)
  join(sea, () => 0)
  join(sea, () => 0)
  sea.frame.update()
  return { sea, image: () => updateWavePages(sea.rt, sea.deformation, true) }
}

test('the pages the waves carry are bounded with no number boxed a page, an image', () => {
  const { image } = written(12)
  const least = leastHeapGrowth(image, 100)
  assert.ok(least < NUMBER * 24 * 100, `${least} bytes over a hundred images`)
})

test('poses moved at every image carry their rest boxes again with no number boxed a page', () => {
  // Each pose moved inverts it again (`waveInverse`), as develop does: no page's part.
  const { sea, image } = written(48)
  const move = () => {
    for (const { world } of sea.roots) world.elements[13] = world.elements[13] === 1 ? 2 : 1
    image()
  }
  const least = leastHeapGrowth(move, 100)
  assert.ok(least < NUMBER * 96 * 100, `${least} bytes over a hundred images`)
})

test('a plan found again at every image makes no room again for what its groups hold', () => {
  // A compaction of the ranks at every image (`ranksEpoch`): the groups found again, each holding
  // what the group of its pages held (`Held`), written. That room is buffers, counted apart from
  // the heap, whose growth there also follows what the compiler makes of the steps develop shares.
  const { sea, image } = written(12)
  const again = () => (sea.rt.layout.ranksEpoch++, image())
  for (let at = 0; at < 100; at++) again()
  gcOf()()
  const before = process.memoryUsage().arrayBuffers
  for (let at = 0; at < 100; at++) again()
  const grown = process.memoryUsage().arrayBuffers - before
  assert.ok(grown < NUMBER * 24 * 100, `${grown} bytes of buffers over a hundred images`)
})
