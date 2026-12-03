// The list of the cut's roots written by the engine's own writers, on a session of placements over
// a mocked device (`../../placement/append/appendSession.fixture.ts`), between two reads of the
// primed draw's far-field set, each the walk of every root's (`oracle`): a root joining the cut
// (`joinRoots`, the session's join), a compaction of the ranks (`compactSession`, the adoption of a
// cut made beside over the roots that stay) followed by a join of as many roots, and a table grown
// whose roots the session's growth repoints (`growPlacements`, none joining before its cut lands).
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../../placement/append/appendSession.fixture.ts'
import { releaseWebgpuPlacements } from '../../placement/append/webgpuRelease.ts'
import { askNodeRoom } from '../../placement/growth/growthOf.ts'
import { startGrownCut } from '../../placement/growth/grownCutStart.ts'
import { webgpuPlacementApi } from '../../placement/growth/webgpuGrowth.ts'
import { adoptGrownCut } from '../../placement/webgpuGrownCut.ts'
import { growPlacementRows, seatFarField } from '../../placement/rows/rows.ts'
import { readAgainst } from './primeFarFieldWriters.fixture.ts'

test('a root joining the cut (`joinRoots`) is read: the roots held', async () => {
  const world = await session(1)
  try {
    const reads: ReturnType<typeof readAgainst>[] = []
    // The new mesh far-field, its flag's edit read before its roots join: the join alone after.
    await world.join(1, undefined, false, undefined, (mesh) => {
      mesh.farField = true
      reads.push(readAgainst(world, 'joined, before'))
    })
    const [before] = reads,
      after = readAgainst(world, 'joined, after', before)
    assert.equal(after.got.count, before.got.count + 1, 'its far-field mesh counted')
  } finally {
    await world.dispose()
  }
})

test('a compaction (`compactSession`) and as many roots joining are read: the epoch', async () => {
  const world = await session(2)
  try {
    const { rt } = world
    await world.join(1)
    const roots = rt.layout.selectionRoots,
      [dropped] = roots
    // A root the compaction drops, far-field by its row: its source let go for good.
    seatFarField(dropped.placement!.rows, dropped.placement!.index, true)
    releaseWebgpuPlacements(rt, rt.context.draws[0])
    const before = readAgainst(world, 'compacted, before')
    // A cut made beside over the root that stays: its adoption compacts the ranks.
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'adopted')
    await world.join(2)
    const after = readAgainst(world, 'compacted, after', before)
    assert.equal(roots.length, 3, 'as many roots as before')
    assert.equal(after.got.count, before.got.count - 1, 'one far-field fewer')
  } finally {
    await world.dispose()
  }
})

test('a table grown in place (`growPlacements`), its roots repointed: read by value', async () => {
  const world = await session(2)
  try {
    const { rt } = world,
      roots = rt.layout.selectionRoots,
      from = roots[0].placement!.rows
    // A row far-field by its flag alone, which the growth copies with its column.
    seatFarField(from, 1, true)
    const before = readAgainst(world, 'grown, before')
    const to = growPlacementRows(from, 2 * from.capacity)
    webgpuPlacementApi(rt).growPlacements(from, to)
    const repointed = roots.every((root) => root.placement?.rows === to)
    assert.ok(repointed, 'its roots read the new table')
    const after = readAgainst(world, 'grown, after', before)
    assert.equal(after.got, before.got, 'its row’s flag copied with its column: the record it was')
  } finally {
    await world.dispose()
  }
})
