// NO VISIBLE PLACEMENT IS EVER MISSING (#1618). A merged cell's placements give way to the group
// above their roots on the GPU, on the claim that its merged mesh draws there
// (`../../geometry/dag/shader/rootParentWgsl.ts`); the claim is the assemblies' and the cut hand-off's
// to keep, whatever order the asynchronous events land in: a merge landing, a cell undone, a node
// room asked, a cut made beside the running one, its making landing, the swap, a reopen, roots let
// go for a compaction. The world plays them in an order drawn per seed (`visibleWorld.fixture.ts`),
// each frame judged from the running cut's own words (`visibleVerdict.fixture.ts`): a member drawn
// by itself, by its stand-in, or by nothing — and drawn by nothing only outside the frustum.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { askNodeRoom } from './growthOf.ts'
import { startGrownCut } from './grownCutStart.ts'
import { visibleWorld } from './visibleWorld.fixture.ts'

/** The seeds played, the events each plays, the members and their cells' side. */
const SEEDS = 48
const EVENTS = 40
const MEMBERS = 9
const SIDE = 3

/** The first missing members of `world`, with the events before each, as a message. */
const said = (seed: number, world: Awaited<ReturnType<typeof visibleWorld>>) =>
  world.missing
    .slice(0, 3)
    .map(
      ({ rank, row, why, at }) => `seed ${seed}: member ${row} (rank ${rank}) ${why} after ${at}`,
    )
    .join('\n')

test('a merged cell undone while a cut is made beside keeps every placement drawn', async () => {
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(1))
  try {
    const [cell] = world.cells
    cell.error = 1e-4
    await world.merge(cell)
    world.frame()
    world.goLive(cell.owner!, true)
    // A cut that can hold the group is asked beside the running one, packed from the rows as they
    // stand; the cell is undone while it is made, then it is adopted.
    askNodeRoom(world.rt)
    startGrownCut(world.rt)
    world.undo(cell)
    await world.rt.growth?.making
    world.frame()
    world.frame()
    assert.deepEqual(world.missing, [], said(1, world))
  } finally {
    world.dispose()
  }
})

test('a merged mesh that joins while a cut is made beside draws where its row stands', async () => {
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(2))
  try {
    const [cell] = world.cells
    cell.error = 1e-4
    askNodeRoom(world.rt)
    startGrownCut(world.rt)
    await world.merge(cell)
    await world.rt.growth?.making
    world.frame()
    await world.rt.growth?.making
    world.frame()
    world.goLive(cell.owner!, true)
    world.frame()
    assert.deepEqual(world.missing, [], said(2, world))
    assert.ok(world.stats.standIns > 0, 'its placements give way to it')
  } finally {
    world.dispose()
  }
})

test('an adopted cut holds no zero world at its first dispatch', async () => {
  // A merged mesh lands while a cut is made beside the running one: that cut, packed before it,
  // takes it in its room at its adoption. Judged at once (`frame`), before the frame's upload, its
  // every placement stands where its row does — its words and worlds the rows' at its adoption.
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(3))
  try {
    const [cell] = world.cells
    cell.error = 1e-4
    askNodeRoom(world.rt)
    startGrownCut(world.rt)
    await world.merge(cell)
    await world.rt.growth?.making
    world.frame()
    world.frame()
    assert.ok(world.stats.swaps > 0, 'a cut was adopted')
    assert.deepEqual(world.missing, [], said(3, world))
    const { run } = world.rt
    assert.equal(typeof run.gpuSelection!.epoch, 'number', 'stamped at its adoption')
    assert.equal(run.gpuSelection!.epoch, run.rowsEpoch, 'at the rows’ epoch once sent')
  } finally {
    world.dispose()
  }
})

test('in any order the events land, no member is drawn by nothing inside the frustum', async () => {
  const totals = { standIns: 0, swaps: 0, frames: 0 }
  const failed: string[] = []
  for (let seed = 1; seed <= SEEDS; seed++) {
    const world = await visibleWorld(MEMBERS, SIDE, mulberry32(seed))
    try {
      await world.play(EVENTS)
      for (const key of Object.keys(totals) as (keyof typeof totals)[])
        totals[key] += world.stats[key]
      if (world.missing.length) failed.push(said(seed, world))
    } finally {
      world.dispose()
    }
  }
  // The fuzz reaches what it proves: placements given way to a merged mesh, cuts swapped.
  assert.ok(totals.standIns > 0 && totals.swaps > 0, JSON.stringify(totals))
  assert.deepEqual(failed, [], `${failed.length} seeds of ${SEEDS}:\n${failed.join('\n')}`)
})
