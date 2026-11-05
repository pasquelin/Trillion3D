// A frame polls the placements its writes name, for every session of a page, and any doubt polls
// them all (`objectTrackerWrittenOrder.test.ts`: both leave the same).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { rootsRevision, rootWritten, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { markCasting, NO_DISTANCE_FIELD_ROOT } from '../../visibility/shader/castingMark.ts'
import { createShadowMobility } from '../shadows/casters/mobility.ts'
import { createHlodObjects } from './hlodObjects.ts'
import { atlas, elementsOf, field, rootAt } from './objectTracker.fixture.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'

/** `count` roots far apart, a tracker that placed them over the real log of writes, how many
 *  placements each sync asked about. */
function placed(count: number, fields: readonly MeshDistanceField[] = [field]) {
  const roots = Array.from({ length: count }, (_, k) => rootAt(k * 100))
  const tracker = createObjectTracker(new Map([[0, fields]]), atlas)
  const mobility = createShadowMobility()
  mobility.ensure(count, (rank) => roots[rank].world.elements)
  const asked = { now: 0 }
  const moving = (rank: number) => (asked.now++, mobility.moves(rank))
  const sync = (list: readonly TrackedRoot[] = roots) => {
    asked.now = 0
    tracker.sync(list, moving, 0, 1e9, rootsRevision(), writtenRank)
    return asked.now
  }
  sync()
  tracker.takeUpload()
  tracker.takeModified()
  return { roots, tracker, mobility, asked, moving, sync }
}

test('a write asks of the placements of its rank alone, and none again', () => {
  const { roots, tracker, sync } = placed(16)
  assert.equal(sync(), 0, 'still')
  worldMoved(roots[5], 5)
  assert.equal(sync(), 1)
  assert.deepEqual(tracker.takeUpload(), [5])
  assert.equal(sync(), 0)
})

test('a root of several tiles asks of each', () => {
  const tiles = [
    { ...field, tile: 0 },
    { ...field, tile: 1 },
  ] as unknown as MeshDistanceField[]
  const { roots, tracker, sync } = placed(8, tiles)
  assert.equal(tracker.objects.length, 16)
  worldMoved(roots[3], 3)
  assert.equal(sync(), 2)
  assert.equal(tracker.takeUpload().length, 2)
})

test('placements a frame names are polled from last to first, its regions in a poll’s order', () => {
  const { roots, tracker, sync } = placed(16)
  for (const rank of [2, 9, 5]) {
    elementsOf(roots[rank])[12] += 1
    worldMoved(roots[rank], rank)
  }
  assert.equal(sync(), 3)
  const [regions] = tracker.takeModified()
  assert.equal(regions.length, 18, 'a box of each, as they stayed near')
  assert.ok(regions[0] > regions[6] && regions[6] > regions[12], 'rank 9, then 5, then 2')
})

test('a removal takes the last placement to its index, and a later write of its root finds it there', () => {
  const { roots, tracker, sync } = placed(16)
  elementsOf(roots[3]).fill(0, 0, 3)
  worldMoved(roots[3], 3)
  assert.equal(sync(), 1)
  assert.equal(tracker.objects.length, 15)
  assert.equal(tracker.objects[3].rank, 15)
  assert.deepEqual(tracker.takeUpload(), [3])
  tracker.takeModified()
  elementsOf(roots[15])[12] = 7
  worldMoved(roots[15], 15)
  assert.equal(sync(), 1)
  assert.equal(tracker.objects[3].world[12], 7)
  assert.deepEqual(tracker.takeUpload(), [3])
  worldMoved(roots[3], 3)
  assert.equal(sync(), 0, 'a root no placement stands for asks nothing, as a poll reads none of it')
})

test('whether a placement moves names its rank, and a write that names none asks of them all', () => {
  const { roots, tracker, mobility, sync } = placed(16)
  mobility.move(4, roots[4].world.elements, true)
  assert.equal(sync(), 1)
  assert.equal(tracker.objects[4].moving, true)
  rootWritten()
  assert.equal(sync(), 16)
  worldMoved(roots[1])
  assert.equal(sync(), 16, 'a caller that knows no rank')
  mobility.rearrive()
  assert.equal(sync(), 16, 'whether every placement moves')
  assert.equal(tracker.objects[4].moving, false)
})

test('past half the placements, written or listed, a frame asks of them all', () => {
  const { roots, sync } = placed(16)
  const write = (count: number) => {
    for (let rank = 0; rank < count; rank++) worldMoved(roots[rank], rank)
  }
  write(8)
  assert.equal(sync(), 8)
  write(9)
  assert.equal(sync(), 16)
  const again = placed(
    16,
    Array.from({ length: 5 }, (_, tile) => ({ ...field, tile })),
  )
  worldMoved(again.roots[0], 0)
  assert.equal(again.sync(), 5, 'one rank of 80 placements')
  for (let rank = 0; rank < 8; rank++) worldMoved(again.roots[rank], rank)
  assert.equal(again.sync(), 40, 'eight ranks, half')
  for (let rank = 0; rank < 8; rank++) worldMoved(again.roots[rank], rank)
  worldMoved(again.roots[8], 8)
  assert.equal(again.sync(), 80, 'nine writes, but 45 placements of 80')
})

test('a list read as a whole leaves each placement at its new rank, where a write finds it', () => {
  const { roots, tracker, sync } = placed(16)
  worldMoved(roots[0], 0)
  assert.equal(sync(), 1, 'the chains made over the first list')
  const reversed = [...roots].reverse()
  sync(reversed)
  const root = reversed[2]
  elementsOf(root)[12] = 9
  worldMoved(root, 2)
  assert.equal(sync(reversed), 1)
  assert.equal(tracker.objects.find((entry) => entry.root === root)!.world[12], 9)
})

test('a root replaced at its rank is read again as a whole, a write naming no rank saying so', () => {
  const { roots, tracker, sync } = placed(16)
  roots[2] = rootAt(4242)
  rootWritten()
  sync()
  assert.equal(tracker.objects.filter((entry) => entry.root === roots[2]).length, 1)
})

test('a root replaced at a rank a write names is read again as a whole', () => {
  const { roots, tracker, sync } = placed(16)
  roots[2] = rootAt(4242)
  rootWritten(2)
  sync()
  assert.equal(tracker.objects.filter((entry) => entry.root === roots[2]).length, 1)
})

test('a number earlier than the last read names nothing: every placement is asked', () => {
  const { roots, tracker, moving, asked } = placed(16)
  worldMoved(roots[0], 0)
  asked.now = 0
  tracker.sync(roots, moving, 0, 1e9, rootsRevision() - 2, writtenRank)
  assert.equal(asked.now, 16)
})

test('a rank no root holds, or a rank twice, asks nothing more', () => {
  const { roots, sync } = placed(16)
  rootWritten(1e6)
  assert.equal(sync(), 0)
  worldMoved(roots[1], 1)
  worldMoved(roots[1], 1)
  worldMoved(roots[1], 1)
  assert.equal(sync(), 1)
})

test('a walk that throws is not taken for one that ended: the next asks of them all, and what it left listed is gone', () => {
  const { roots, tracker, mobility, sync } = placed(16)
  worldMoved(roots[1], 1)
  worldMoved(roots[2], 2)
  let failing = true
  const refusing = (rank: number) => {
    if (failing) throw new Error('refused')
    return mobility.moves(rank)
  }
  assert.throws(() => tracker.sync(roots, refusing, 0, 1e9, rootsRevision(), writtenRank))
  failing = false
  assert.equal(sync(), 16)
  assert.deepEqual(tracker.takeUpload(), [1, 2])
  worldMoved(roots[2], 2)
  assert.equal(sync(), 1, 'listed by the walk that threw, and listed again')
  assert.deepEqual(tracker.takeUpload(), [2])
})

test('a stand-in reads its root: a write on the root reaches it, one on another does not', () => {
  const cell = { ...field, mesh: 7, hlodCell: true } as unknown as MeshDistanceField
  const roots = Array.from({ length: 16 }, (_, k) => rootAt(k * 100))
  roots[6].hlod = {}
  delete roots[6].mesh
  const hlod = createHlodObjects([field, cell])
  const world = { draws: () => true }
  const mobility = createShadowMobility()
  mobility.ensure(roots.length, (rank) => roots[rank].world.elements)
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  let asked = 0
  const moves = (rank: number) => (asked++, mobility.moves(rank))
  const sync = () => {
    const joined = hlod.join(roots, world)
    asked = 0
    tracker.sync(joined, hlod.movingOf(roots, joined, moves), 0, 1e9, rootsRevision(), writtenRank)
    return asked
  }
  sync()
  const standIn = () => tracker.objects.find((entry) => entry.root.standsFor === 6)!
  assert.equal(standIn().rank, 16)
  elementsOf(roots[6])[12] = 77
  worldMoved(roots[6], 6)
  assert.equal(sync(), 1)
  assert.equal(standIn().world[12], 77)
  mobility.move(6, roots[6].world.elements, true)
  assert.equal(sync(), 1)
  assert.equal(standIn().moving, true)
  markCasting(roots[6], NO_DISTANCE_FIELD_ROOT, 6)
  assert.equal(sync(), 1)
  assert.equal(standIn().visible, false)
  worldMoved(roots[5], 5)
  assert.equal(sync(), 1)
  assert.equal(standIn().version, 1)
  rootWritten(16)
  assert.equal(sync(), 0, 'the list’s rank of a stand-in is no root’s: no writer names it')
})

test('each session reads every write from where it last read: none lost, none taken from another', () => {
  const a = placed(16)
  const b = placed(16)
  for (const session of [a, b]) {
    elementsOf(session.roots[1])[12] = 11
    worldMoved(session.roots[1], 1)
  }
  a.sync()
  elementsOf(a.roots[2])[12] = 22
  worldMoved(a.roots[2], 2)
  elementsOf(b.roots[3])[12] = 33
  worldMoved(b.roots[3], 3)
  assert.equal(a.sync(), 2, 'its rank and that of the other session’s write')
  assert.equal(a.tracker.objects[2].world[12], 22)
  assert.equal(b.sync(), 3, 'all three since its last read')
  assert.equal(b.tracker.objects[1].world[12], 11)
  assert.equal(b.tracker.objects[3].world[12], 33)
  assert.equal(b.tracker.objects[2].world[12], 200, 'the other session’s rank found it level')
  assert.equal(a.sync(), 0)
})
