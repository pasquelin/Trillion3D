// The requests at a compaction of the session's ranks (`./pageRequests.ts`, `renumberRequests`): the
// pages asked of the placements let go leave, the kept set, its closure and the prefetches take the
// new packed ranks, and the streaming pages requested over the compacted world are those the table
// rebuilt from the whole cut names, frame after frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageRequests } from './pageRequests.ts'
import {
  referenceRequests,
  requestFrames,
  requestWorld,
  type RequestWorld,
} from './pageRequests.fixture.ts'
import { postPackedBases } from '../selection/placements.ts'
import {
  compactList,
  packedRenumbering,
  renumberHeld,
  renumberingOf,
  type RankMap,
} from '../../placement/ranks/rankMap.ts'

/** The streaming pages a table requests, in increasing order. */
const requestedOf = (table: { keys: ArrayLike<number>; count: number }) =>
  Array.from({ length: table.count }, (_, at) => table.keys[at]).sort((a, b) => a - b)

/** The placements of the second primitive let go: the map a compaction gives `world`'s ranks. */
function secondPrimitiveLetGo({ roots, placement }: RequestWorld): RankMap {
  const first = roots[0].pages
  const rootRanks = renumberingOf(roots.length, (old) => roots[old].pages === first)
  return {
    roots: rootRanks,
    packed: packedRenumbering(
      rootRanks,
      placement.baseOfRoot,
      (old) => roots[old].pages.length,
      placement.packedCount,
    ),
    items: renumberingOf(0, () => true),
  }
}

/** `world` laid out at `map`'s ranks, as a compaction lays the session out (`compactSession`):
 *  its roots, their packed bases and their packed pages, in place. */
function layOut({ roots, placement, packed }: RequestWorld, map: RankMap) {
  compactList(roots, map.roots)
  postPackedBases(roots, placement)
  packed.length = 0
  for (const root of roots) for (const rec of root.pages) packed.push(rec)
}

test('the requests keep what they ask at its new ranks once the placements of a primitive are let go', () => {
  const world = requestWorld(),
    options = world.options(),
    owner = {}
  const kept = createPageRequests({ ...options, owner })
  for (const { cuts } of requestFrames(world, 20)) kept.take(cuts)
  // A prefetch of a page of the third placement, which a compaction moves down.
  const third = world.placement.baseOfRoot[2] + 5
  kept.prefetch([third], 3)
  const map = secondPrimitiveLetGo(world)
  // Heard while the old ranks stand, as every table that holds them hears it.
  renumberHeld(owner, map)
  layOut(world, map)
  // Its own closure over the world laid out, the streaming pages' parents as the kept ones read them.
  const rebuilt = referenceRequests({ ...world.options(), parents: options.parents })
  rebuilt.prefetch({ pages: [map.packed.of(third)], updates: 3 })
  for (const [f, { cuts }] of requestFrames(world, 20, 11).entries()) {
    kept.take(cuts)
    rebuilt.take(cuts)
    assert.deepEqual(
      requestedOf(kept),
      [...rebuilt.keys].sort((a, b) => a - b),
      `frame ${f}: requested`,
    )
  }
})
