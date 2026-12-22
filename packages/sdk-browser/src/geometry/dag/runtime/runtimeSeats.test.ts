// The loaded cells' actors take the slots of a running cut, on the kit's device: a slot is taken,
// drawn from, given back once its actor's pages read resident nowhere, and taken by another cell's; an
// actor no slot is left for, or that none holds, waits. What the device holds is what the host wrote,
// and the cut draws what the world packed whole draws of the actors seated.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { viewTexture } from '../../../../../../tests/kit/fakeDevice/fakeWorldPose.ts'
import { seeded } from '../../../session/world/loading/state.fixture.ts'
import { recordWordAt } from '../../../gpu/core/recordTexture.fixture.ts'
import { rootOfPacked, UNSEATED } from '../../selection/placements.ts'
import { childBase, CLUSTER_WORDS } from '../layout.ts'
import { residentFlags } from '../layout.fixture.ts'
import { ruleResidency } from '../readiness.fixture.ts'
import { hostStretches } from '../hostStretches.fixture.ts'
import { drawnBy, packings, residentPages, type Packings } from '../pack/packSlots.fixture.ts'
import { FRAME_TABLE, INFO_SHIFT_WORD, RECORD_SHIFT_WORD, ROOT_WORD } from '../frameTable.ts'
import { kernelUniforms } from '../selection/selectionHelpers.fixture.ts'
import { instanceOf } from '../worlds/worldLinks.ts'
import type { DagRoot } from '../types.ts'
import { CLUSTER_TABLE } from '../cut/cutTables.ts'
import { createGpuDagSelection } from '../selection/selection.ts'
import { mockDagDevice } from '../selection/selection.fixture.ts'

/** Seed `seed`'s world, running on a cut of `count` slots, and the same packed whole. */
async function seatsOf(seed: number, count: number) {
  installGpuGlobals()
  const world = packings(seed, count),
    { cut, placementsOf } = world
  const { device } = mockDagDevice(cut)
  const selection = (await createGpuDagSelection(device, cut, { roots: hostStretches(cut) }))!
  const seats = selection.seats!,
    flags = residentPages(cut, world)
  /** The next image's residency: a page reads resident while its placement is seated. */
  const sync = () =>
    selection.updateResidency({
      length: cut.pageCount,
      flag: (page) => Number(seats.seated(rootOfPacked(cut.pageIndex, page)) && flags[page]),
    })
  const bits = () =>
    new Uint32Array(cut.coldWords.buffer, cut.coldWords.byteOffset, cut.coldWords.length)
  const rule = () => ({
    ready: residentFlags(bits(), cut, 0),
    childReady: residentFlags(bits(), cut, childBase(cut.pageCount)),
  })
  sync()
  return {
    ...{ world, cut, placementsOf, cells: [...placementsOf.keys()], selection, seats, sync, rule },
    /** The words that lead placement `w` to its slot, as the device's next cut reads them. */
    shiftsOf(w: number) {
      selection.dispatch(kernelUniforms(cut, world.roots, world.s.camera, 1e-2))
      const texture = viewTexture(selection.cutTables()!.views.frames),
        at = recordWordAt(FRAME_TABLE, texture, 'Row', w)
      return [RECORD_SHIFT_WORD, INFO_SHIFT_WORD, ROOT_WORD].map((k) => texture.words![at + k])
    },
    drawn: () => drawnBy(cut, world, rule),
    slotOf: (cell: number) => {
      const w = placementsOf.get(cell)![0]
      return cut.shares.indexOf(w) - cut.slots!.firstShare
    },
    /** The device's clusters words are the host's, record for record. */
    sent() {
      const texture = viewTexture(selection.cutTables()!.clusters)
      const host = new Uint32Array(
        cut.clusters.buffer,
        cut.clusters.byteOffset,
        cut.clusters.length,
      )
      for (const { recordBase, clusters } of cut.slots!.slots)
        for (let n = recordBase; n < recordBase + clusters; n++) {
          const at = recordWordAt(CLUSTER_TABLE, texture, 'Cluster', n)
          for (let k = 0; k < CLUSTER_WORDS; k++)
            if (texture.words![at + k] !== host[n * CLUSTER_WORDS + k]) return false
        }
      return true
    },
  }
}

/** What the world packed whole draws, the actors of the cells not among `sat` left out. */
function wholeDrawn(world: Packings, sat: readonly number[]) {
  const { whole, placementsOf } = world
  for (const [cell, ws] of placementsOf)
    for (const w of ws) whole.rootNodes[w] = sat.includes(cell) ? whole.rootBases[w] : NO_INDEX
  return drawnBy(whole, world)
}

/** The first seed from `from` on whose world has `cells` cells of an actor at least. */
function seedOf(cells: number, from = 1) {
  for (let seed = from; ; seed++) if (packings(seed, 1).placementsOf.size >= cells) return seed
}

test('a cell loaded seats its actor, which draws; let go, its slot goes to another cell’s', async () => {
  const run = await seatsOf(seedOf(2), 1),
    { cells, seats, placementsOf, cut } = run,
    [a, b] = cells
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, []), 'no actor before a cell is loaded')
  seats.hold(a)
  run.sync()
  assert.equal(run.slotOf(a), 0)
  assert.ok(placementsOf.get(a)!.every(seats.seated))
  for (const w of placementsOf.get(a)!)
    assert.equal(seats.carrier(instanceOf(cut.worldSources[w] as DagRoot)), w)
  assert.ok(run.sent(), 'its records are on the device')
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, [a]))
  // Let go: drawn no more at once, its slot its own till its pages read resident nowhere.
  seats.release(a)
  assert.ok(placementsOf.get(a)!.every((w) => cut.rootNodes[w] === NO_INDEX && !seats.seated(w)))
  assert.equal(seats.carrier(0), -1, 'nothing of it is met by a ray')
  seats.hold(b)
  assert.equal(run.slotOf(a), 0, 'its slot not free yet')
  assert.equal(seats.waiting, 0, 'the other waits for a slot that is left: no larger cut is owed')
  run.sync()
  assert.ok(placementsOf.get(a)!.every((w) => cut.infoShift[w] === UNSEATED))
  assert.equal(run.slotOf(b), 0)
  run.sync()
  assert.ok(run.sent())
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, [b]))
})

test('the device’s words lead each placement to its slot, and to none once it left', async () => {
  const run = await seatsOf(seedOf(1), 1),
    { cut, seats, placementsOf } = run,
    [a] = run.cells,
    [w] = placementsOf.get(a)!,
    host = () => [cut.recordShift[w], cut.infoShift[w], cut.rootNodes[w]]
  assert.deepEqual(run.shiftsOf(w), [0, UNSEATED, NO_INDEX])
  seats.hold(a)
  run.sync()
  assert.deepEqual(run.shiftsOf(w), host())
  assert.equal(cut.rootNodes[w], cut.slots!.slots[0].nodeBase)
  seats.release(a)
  run.sync()
  assert.deepEqual(run.shiftsOf(w), [0, UNSEATED, NO_INDEX])
})

test('an actor that takes a slot reads nothing resident there, whatever the last one held', async () => {
  // The larger actor second: what the smaller left past its own clusters shows.
  const pagesOf = ({ placementsOf, cut }: Packings) =>
    [...placementsOf].map(([cell, [w]]) => [cut.cutLinks[w].pageCount, cell])
  let seed = seedOf(2)
  while (new Set(pagesOf(packings(seed, 1)).map(([count]) => count)).size < 2)
    seed = seedOf(2, seed + 1)
  const run = await seatsOf(seed, 1),
    { cut, whole, placementsOf } = run.world,
    sizes = pagesOf(run.world).sort(([m], [n]) => m - n),
    [a, b] = [sizes[0][1], sizes.at(-1)![1]]
  run.seats.hold(a)
  run.sync()
  run.seats.release(a)
  run.seats.hold(b)
  // Its pages read resident still, as before the clusters' pass: the slot stays its own.
  const flagged = residentPages(run.cut, run.world)
  run.selection.updateResidency({ length: run.cut.pageCount, flag: (page) => flagged[page] })
  assert.equal(run.slotOf(a), 0)
  run.sync()
  assert.equal(run.slotOf(b), 0)
  // Page for page what the world packed whole reads with nothing resident.
  const { pageBase, pageCount } = cut.cutLinks[placementsOf.get(b)![0]],
    read = ({ ready, childReady }: ReturnType<typeof run.rule>) =>
      [ready, childReady].map((flags) => [...flags.subarray(pageBase, pageBase + pageCount)])
  const none = read(ruleResidency(whole, new Uint8Array(whole.pageCount)))
  assert.ok(none.flat().includes(1), 'a cluster nothing finer stands under')
  assert.deepEqual(read(run.rule()), none)
})

test('the extent of the placements never follows the slots, only the rows parked', async () => {
  const run = await seatsOf(seedOf(1), 1),
    { cut, seats, selection, placementsOf } = run,
    [a] = run.cells,
    [w] = placementsOf.get(a)!,
    root = cut.worldSources[w] as DagRoot & { parked?: boolean }
  root.localBox = new Float64Array([0, 0, 0, 1, 1, 1])
  const held = () => selection.placementBoxes().placements
  const all = held()
  seats.hold(a)
  assert.equal(held(), all)
  seats.release(a)
  assert.equal(held(), all)
  run.sync()
  assert.equal(held(), all)
  root.parked = true
  selection.parkWorld(w, true)
  assert.equal(held(), all - 1)
})

test('an actor let go then held again before its slot is free keeps it', async () => {
  const run = await seatsOf(seedOf(2), 1),
    [a] = run.cells
  run.seats.hold(a)
  run.sync()
  const { revision } = run.cut.slots!
  run.seats.release(a)
  run.seats.hold(a)
  run.sync()
  assert.equal(run.cut.slots!.revision, revision, 'no slot moved')
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, [a]))
})

test('an actor waits while every slot is taken, or while none holds it', async () => {
  const run = await seatsOf(seedOf(3), 1),
    { cells, seats, cut } = run,
    [a, b, c] = cells
  seats.hold(a)
  seats.hold(b)
  seats.hold(c)
  run.sync()
  assert.equal(seats.waiting, 2)
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, [a]))
  seats.release(c)
  assert.equal(seats.waiting, 1, 'one let go waits no more')
  // Its slot free, but too small for the one that waits.
  const { nodes } = cut.slots!.slots[0]
  cut.slots!.slots[0].nodes = 0
  seats.release(a)
  run.sync()
  assert.equal(seats.waiting, 1)
  assert.equal(run.slotOf(b) >= 0, false)
  cut.slots!.slots[0].nodes = nodes
  seats.hold(a)
  assert.equal(run.slotOf(a), 0)
})

test('a placement parked while its actor had no slot stays parked in it, till it is put back', async () => {
  const run = await seatsOf(seedOf(1), 1),
    { cut, seats, selection, placementsOf } = run,
    [a] = run.cells,
    [w] = placementsOf.get(a)!,
    root = cut.worldSources[w] as { parked?: boolean }
  root.parked = true
  selection.parkWorld(w, true)
  seats.hold(a)
  assert.equal(cut.rootNodes[w], NO_INDEX)
  root.parked = false
  selection.parkWorld(w, false)
  assert.equal(cut.rootNodes[w], cut.slots!.slots[0].nodeBase)
  seats.release(a)
  selection.parkWorld(w, false)
  assert.equal(cut.rootNodes[w], NO_INDEX, 'put back without a slot, it draws nothing')
})

test('whatever cells come and go, the cut draws the actors seated as the world packed whole', async () => {
  let swaps = 0
  for (let from = 1; swaps < 1000;) {
    const seed = seedOf(3, from)
    from = seed + 1
    const run = await seatsOf(seed, 2),
      next = seeded(seed),
      held = new Set<number>()
    for (let step = 0; step < 50; step++, swaps++) {
      const cell = run.cells[Math.floor(next() * run.cells.length)]
      if (held.delete(cell)) run.seats.release(cell)
      else {
        held.add(cell)
        run.seats.hold(cell)
      }
      if (next() < 0.5) run.sync()
    }
    run.sync()
    run.sync()
    const sat = run.cells.filter((cell) => run.slotOf(cell) >= 0)
    assert.equal(sat.length, Math.min(2, held.size), `seed ${seed}: the slots taken`)
    assert.ok(sat.every((cell) => held.has(cell)))
    assert.equal(run.seats.waiting, held.size - sat.length)
    assert.ok(run.sent(), `seed ${seed}`)
    assert.deepEqual(run.drawn(), wholeDrawn(run.world, sat), `seed ${seed}`)
  }
})
