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
import { gcOf } from '../../../../math/src/collector.fixture.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { askNodeRoom, growing } from './growthOf.ts'
import { startGrownCut } from './grownCutStart.ts'
import { visibleWorld } from './visibleWorld.fixture.ts'
import { updateWebgpuPlacements } from '../webgpuPlacements.ts'
import { rootRankOfRow } from '../update.ts'
import { seatDrawDistance, seatRootParent } from '../rows/rows.ts'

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
  const failed: string[] = [],
    collect = gcOf()
  for (let seed = 1; seed <= SEEDS; seed++) {
    const world = await visibleWorld(MEMBERS, SIDE, mulberry32(seed))
    try {
      await world.play(EVENTS)
      for (const key of Object.keys(totals) as (keyof typeof totals)[])
        totals[key] += world.stats[key]
      if (world.missing.length) failed.push(said(seed, world))
    } finally {
      world.dispose()
      // Each seed is a whole session: left to pile up, they hold two gigabytes.
      collect()
    }
  }
  // The fuzz reaches what it proves: placements given way to a merged mesh, cuts swapped.
  assert.ok(totals.standIns > 0 && totals.swaps > 0, JSON.stringify(totals))
  assert.deepEqual(failed, [], `${failed.length} seeds of ${SEEDS}:\n${failed.join('\n')}`)
})

type World = Awaited<ReturnType<typeof visibleWorld>>

/** A world whose first cell is merged, given way to and drawn, then `spoil`ed: its stand-in no
 *  longer drawn by the cut, every member of it must be drawn by itself (#1618). */
async function standInSpoiled(seed: number, spoil: (world: World) => void) {
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(seed))
  try {
    const [cell] = world.cells
    cell.error = 1e-4
    await world.merge(cell)
    world.frame()
    world.goLive(cell.owner!, true)
    world.frame()
    assert.ok(world.stats.standIns > 0, 'its placements give way to it first')
    spoil(world)
    world.frame()
    assert.deepEqual(world.missing, [], said(seed, world))
  } finally {
    world.dispose()
  }
}

/** The merged mesh of `world`'s first cell: its row written as `write` says, then followed. */
const standInRow = (world: World, write: (rows: World['cells'][0]['owner'] & object) => void) => {
  const owner = world.cells[0].owner!
  write(owner)
  updateWebgpuPlacements(world.rt, owner.rows, owner.row, owner.row)
}

test('a stand-in parked while its cell is live leaves every placement of it drawn', () =>
  standInSpoiled(4, (world) => standInRow(world, ({ rows, row }) => (rows.live[row] = 0))))

test('a stand-in at a world of no scale leaves every placement of it drawn', () =>
  standInSpoiled(5, (world) =>
    standInRow(world, ({ rows, row }) => rows.matrices.fill(0, row * 16, row * 16 + 16)),
  ))

test('a stand-in beyond its draw distance leaves every placement of it drawn', () =>
  standInSpoiled(6, (world) =>
    standInRow(world, ({ rows, row }) =>
      seatDrawDistance(rows, row, { min: 0, max: 0.5, perInstance: false }),
    ),
  ))

test('a stand-in no rank of the running cut reads leaves every placement of it drawn', async () => {
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(7))
  try {
    const [first, cell] = world.cells
    first.error = cell.error = 1e-4
    // A cell given way to first: the running cut names groups.
    await world.merge(first)
    world.frame()
    world.goLive(first.owner!, true)
    world.frame()
    // The next one's merged mesh lands while a cut is made beside the running one: no rank reads
    // it yet.
    askNodeRoom(world.rt)
    startGrownCut(world.rt)
    await world.merge(cell)
    const owner = cell.owner!
    const roots = world.rt.layout.selectionRoots
    assert.equal(rootRankOfRow(roots, owner.rows, owner.row), -1, 'not adopted yet')
    world.goLive(owner, true)
    const before = world.stats.standIns
    world.frame(false)
    assert.deepEqual(world.missing, [], said(7, world))
    assert.equal(world.stats.standIns - before, first.members.length, 'the first cell alone')
  } finally {
    world.dispose()
  }
})

test('two cells of the same group values each give way to their own stand-in alone', async () => {
  // Their groups are one node of the table, as the packing shares a group's (`packParents.ts`):
  // each placement names its own stand-in, so one cell's stand-in parked keeps its placements
  // drawn while the other's give way.
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(8))
  try {
    const [first, second] = world.cells
    first.error = second.error = 1e-4
    await world.merge(first)
    await world.merge(second)
    world.frame()
    world.goLive(first.owner!, true)
    world.goLive(second.owner!, true)
    world.frame()
    const before = world.stats.standIns
    standInRow(world, ({ rows, row }) => (rows.live[row] = 0))
    world.frame()
    assert.deepEqual(world.missing, [], said(8, world))
    assert.equal(world.stats.standIns - before, second.members.length, 'the other cell gives way')
  } finally {
    world.dispose()
  }
})

test('an instance of an assembly compiled into the scene gives way on its group alone', async () => {
  // No merged mesh stands in for it: its group's clusters lie in the assembly's own primitive.
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(9))
  try {
    const rows = world.rt.layout.selectionRoots[0].placement!.rows
    seatRootParent(rows, 0, { error: 1e-4, sphere: [0, 0, 0, 1.5] })
    updateWebgpuPlacements(world.rt, rows, 0, 0)
    askNodeRoom(world.rt)
    startGrownCut(world.rt)
    await world.rt.growth?.making
    world.frame()
    world.frame()
    const gaveWay = world.missing.filter(({ row, why }) => row === 0 && why.startsWith('gives way'))
    assert.ok(gaveWay.length > 0, 'it gives way, no stand-in asked of it')
  } finally {
    world.dispose()
  }
})

test('a growth the running cut takes in place is no swap: the fuzz counts only a cut adopted', async () => {
  // Roots taken in place adopt nothing: the running cut stays, and `totals.swaps` proves a cut
  // made beside was adopted only when one was.
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(10))
  try {
    const running = world.rt.run.gpuSelection
    // A growth asked with no root to add: the running cut takes it in place.
    growing(world.rt).asked = true
    startGrownCut(world.rt)
    assert.ok(world.rt.growth?.ready?.inPlace, 'taken in place')
    world.swap()
    assert.equal(world.rt.run.gpuSelection, running)
    assert.equal(world.stats.swaps, 0)
  } finally {
    world.dispose()
  }
})

test('a merged mesh moved to another seat is the stand-in its placements give way to at its new row', async () => {
  // A mesh moved (`moveTo`) holds a new seat, its old row parked: the stand-in its placements name
  // is the mesh's seat as it stands, read again at the next adoption, never the seat it left.
  const world = await visibleWorld(MEMBERS, SIDE, mulberry32(11))
  try {
    const [cell] = world.cells
    cell.error = 1e-4
    await world.merge(cell)
    world.frame()
    const owner = cell.owner!
    world.goLive(owner, true)
    world.frame()
    const { refused, rows: moved } = await world.add(1)
    assert.ok(!refused)
    owner.seats.set(owner.merged.owner, { batch: { rows: moved }, row: 0 } as never)
    owner.rows.live[owner.row] = 0
    updateWebgpuPlacements(world.rt, owner.rows, owner.row, owner.row)
    owner.rows = moved
    // A cut made beside and adopted writes every placement's words from the rows.
    askNodeRoom(world.rt)
    startGrownCut(world.rt)
    await world.rt.growth?.making
    world.frame()
    const before = world.stats.standIns
    world.frame()
    assert.deepEqual(world.missing, [], said(11, world))
    assert.equal(world.stats.standIns - before, cell.members.length, 'they give way to it')
  } finally {
    world.dispose()
  }
})
