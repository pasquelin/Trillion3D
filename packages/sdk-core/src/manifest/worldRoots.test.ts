// An HLOD 0 cell holds the bundles of its HLOD 1 roots, and a bundle's pages are ranges of it,
// read off the table; each chain cell names the objects it holds and their world actors. The
// table's records are read in `worldRootsTable.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../contracts/cache.ts'
import { bundlePageRanges } from './worldRoots.ts'
import {
  worldPage,
  worldRootsFixture,
} from '../../../sdk-browser/src/geometry/hlod/worldRootsPages.fixture.ts'
import { encodeWorldRoots } from './worldRootsRecords.fixture.ts'
import { readWorldRoots } from './worldRootsTable.ts'

const refused = (error: unknown) => error instanceof EngineError && error.code === 'INVALID_CACHE'

test('each HLOD 0 cell names the bundles it holds, ascending', () => {
  const { table } = worldRootsFixture()
  assert.deepEqual(table.hlod, [[1, 3], [2, 3], [0]])
})

test("a bundle's pages are the ranges its records name, tiling it exactly", () => {
  const { table, bin } = worldRootsFixture()
  const { offset, bytes } = table.bundles[2]
  const [page] = bundlePageRanges(table, 2)
  const own = bin.subarray(offset, offset + bytes)
  assert.deepEqual(
    [...own.subarray(page.offset, page.offset + page.bytes)],
    [...worldPage(2).bytes],
  )
  assert.deepEqual(
    bundlePageRanges(table, 3).map(({ offset }) => offset),
    [0, 1, 2].map((k) => k * worldPage(3).bytes.byteLength),
    'a bundle of three pages, end to end',
  )
  // A record naming another bundle, or a page that does not start where the last ended.
  const { spec } = worldRootsFixture()
  spec.pages[2] = { ...spec.pages[2], offset: 4 }
  assert.throws(
    () => bundlePageRanges(readWorldRoots(encodeWorldRoots(spec)), 2),
    refused,
    'a page out of its place',
  )
})

test('each chain cell names the objects it holds and the world actors that poured them', () => {
  const { spec } = worldRootsFixture()
  // Cells 0 and 1 lie in cell 2: cell 0 holds nodes 4 and 9, poured by "west", cell 1 node 6,
  // poured by an actor whose id takes seven bytes; cell 2 holds none of its own.
  spec.chain.parent.set([2, 2, -1])
  spec.objects = {
    nodeStart: Uint32Array.of(0, 2, 3, 3),
    nodes: Uint32Array.of(4, 9, 6),
    actorStart: Uint32Array.of(0, 1, 2, 2),
    actors: Uint32Array.of(0, 1),
  }
  spec.worldActors = ['west', 'tour-é']
  const table = readWorldRoots(encodeWorldRoots(spec))
  assert.deepEqual(table.objects, spec.objects)
  assert.deepEqual(table.worldActors, spec.worldActors)
  // A cell naming a world actor the table does not list is refused whole.
  spec.objects.actors[1] = 2
  assert.throws(() => readWorldRoots(encodeWorldRoots(spec)), refused)
})
