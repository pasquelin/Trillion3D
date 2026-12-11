// Whatever the writes, a frame that polls the placements they name leaves what a poll of them all
// leaves: the same table, records and regions, in the same order.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { rootsRevision, rootWritten, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { settleRoot } from '../../placement/hidden.ts'
import { markCasting, NO_DISTANCE_FIELD_ROOT } from '../../visibility/shader/castingMark.ts'
import { createShadowMobility } from '../shadows/casters/mobility.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { atlas, elementsOf, field, rootAt, type Root } from './objectTracker.fixture.ts'
import { createObjectTracker } from './objectTracker.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'

/** What a tracker has left: its table, then the records and regions it would hand on. */
function leaves(tracker: ReturnType<typeof createObjectTracker>) {
  const table = tracker.objects.map((entry) => [
    entry.rank,
    entry.version,
    entry.visible,
    entry.parked,
    entry.moving,
    entry.mark,
    Array.from(entry.box),
    Array.from(entry.world),
  ])
  return { table, upload: [...tracker.takeUpload()], modified: tracker.takeModified() }
}

/** One write of a seeded kind through the home of it. */
function writeOne(
  roots: Root[],
  rank: number,
  kind: number,
  mobility: ReturnType<typeof createShadowMobility>,
) {
  const root = roots[rank]
  const elements = elementsOf(root)
  if (kind === 0) elements[12] += 0.25
  else if (kind === 1) elements[13] += 900
  else if (kind === 2) elements.fill(0, 0, 3)
  else if (kind === 3) elements.set(IDENTITY_MATRIX4.subarray(0, 3))
  if (kind <= 3) worldMoved(root, rank)
  else if (kind === 4) mobility.move(rank, elements, true)
  else if (kind === 5) mobility.park(rank)
  else if (kind === 6) mobility.settle(rank & 1)
  else if (kind === 7) markCasting(root, rank & 1 ? NO_DISTANCE_FIELD_ROOT : 0, rank)
  else if (kind === 8) {
    ;(root as { hidden?: boolean }).hidden = !root.hidden
    settleRoot(root as never, rank, undefined, rank % 3 === 0)
  } else rootWritten(rank + 5000)
}

test('whatever the writes, a frame leaves what a poll of every placement leaves, bit for bit', () => {
  const random = lcgRandom(7)
  const int = (below: number) => Math.floor(random() * below)
  let walked = 0,
    whole = 0
  for (const count of [8, 21, 64, 200]) {
    const tiles = [field, { ...field, tile: 1 }] as unknown as MeshField[]
    const roots = Array.from({ length: count }, (_, k) => rootAt(k * 10))
    const fields = new Map([[0, tiles]])
    const named = createObjectTracker(fields, atlas),
      polled = createObjectTracker(fields, atlas)
    const mobility = createShadowMobility()
    mobility.ensure(count, (rank) => roots[rank].world.elements)
    const moving = (rank: number) => (walked++, mobility.moves(rank)),
      all = (rank: number) => (whole++, mobility.moves(rank))
    for (let frame = 0; frame < 300; frame++) {
      const writes = int(4) === 0 ? 0 : 1 + int(Math.max(2, count >> 1))
      for (let k = 0; k < writes; k++) writeOne(roots, int(count), int(10), mobility)
      if (int(40) === 0) rootWritten()
      const revision = rootsRevision()
      named.sync(roots, moving, 0, 1e9, revision, writtenRank)
      polled.sync(roots, all, 0, 1e9, revision)
      assert.deepStrictEqual(leaves(named), leaves(polled), `${count} roots, frame ${frame}`)
    }
  }
  assert.ok(walked * 2 < whole, `the walk asked of ${walked}, the poll of ${whole}`)
})
