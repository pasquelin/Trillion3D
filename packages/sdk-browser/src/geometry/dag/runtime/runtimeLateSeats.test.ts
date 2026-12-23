// HLOD actors whose records come with their cells (`LateActor`): the world is packed without them,
// each takes its slots once they are in, and the cut then draws what the world packed whole does;
// till then, and once they are let go, its cell waits for it as for one whose pages are missing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seeded } from '../../../session/world/loading/state.fixture.ts'
import { packings, residentPages } from '../pack/packSlots.fixture.ts'
import { slotRoom } from '../pack/packSlots.ts'
import { atOnce } from '../../../frame/scheduling.ts'
import { levelSizesOf, NO_SHAPE } from '../pack/packRoots.ts'
import { hierarchyLevelSizes } from '../hierarchy.ts'
import { cullingInPlace } from '../culling.fixture.ts'
import type { DagRoot } from '../types.ts'
import { createWorldPlacements } from '../worlds/worldPlacements.ts'
import { createWorldFiles } from '../worlds/worldFiles.ts'
import { FILE_HOLD } from '../worlds/worldFileState.ts'
import { actorRoots, LATE_ROOTS } from '../worlds/worldLinks.ts'
import { seatsOf, seedOf, wholeDrawn } from './runtimeSeats.fixture.ts'

test('a world packed without its actors’ records draws, as they come and go, what it does packed whole', async () => {
  let swaps = 0
  for (let from = 1; swaps < 600;) {
    const seed = seedOf(3, from)
    from = seed + 1
    const run = await seatsOf(seed, 2, 1, true),
      { records, cut, placementsOf } = run.world,
      next = seeded(seed),
      held = new Set<number>(),
      come = new Set<number>()
    for (let step = 0; step < 30; step++, swaps++) {
      const cell = run.cells[Math.floor(next() * run.cells.length)]
      if (held.delete(cell)) run.seats.release(cell)
      else {
        if (!come.has(cell)) run.come(cell)
        come.add(cell)
        held.add(cell)
        run.seats.hold(cell)
      }
      if (next() < 0.5) run.sync()
      // The records of a cell let go leave once its actor lies in no slot.
      for (const gone of come)
        if (!held.has(gone) && run.slotOf(gone) < 0) {
          records!.go(gone)
          come.delete(gone)
          for (const w of placementsOf.get(gone)!)
            assert.equal(cut.cutLinks[w].links, NO_SHAPE.links, 'nothing of them is held')
        }
    }
    run.sync()
    run.sync()
    const sat = run.cells.filter((cell) => run.slotOf(cell) >= 0)
    assert.ok(sat.length > 0 || !held.size, `seed ${seed}`)
    assert.ok(run.sent(), `seed ${seed}`)
    assert.deepEqual(run.drawn(), wholeDrawn(run.world, sat), `seed ${seed}`)
  }
})

test('a cell waits for its late actor till its roots are in and resident, and again once it left', () => {
  const counted = new Set<number>()
  for (let seed = seedOf(1), done = 0; done < 40; seed = seedOf(1, seed + 1), done++) {
    const world = packings(seed, 1, 1, true),
      { cut, roots, placementsOf, records } = world
    const { cells, instances, files: slots } = cut.world!
    const files = createWorldFiles(
      slots,
      instances,
      cells,
      () => true,
      () => FILE_HOLD.shows,
    )
    const marks = { mark() {}, markWithParent() {} },
      late = createWorldPlacements(cut, cut.world!, files, marks)
    const [[cell, placements]] = placementsOf,
      at = cut.world!.actorAt.indexOf(placements[0]),
      rows = Math.sign(cut.world!.rows[cell])
    assert.equal(late.missing[at], LATE_ROOTS + rows, 'missing before its records are in')
    records!.come(cell)
    const flags = residentPages(cut, world),
      residency = { length: cut.pageCount, flag: (page: number) => flags[page] }
    late.residency(residency)
    assert.equal(late.missing[at], LATE_ROOTS + rows, 'missing till it takes its slots')
    for (const w of placements) late.actorSeated(w)
    const [w] = placements,
      { pageBase } = cut.cutLinks[w]
    const waited = actorRoots(roots[w]).filter((rank) => !flags[pageBase + rank]).length
    assert.equal(late.missing[at], waited + rows, `seed ${seed}`)
    counted.add(waited)
    for (const w of placements) late.actorLeft(w)
    assert.equal(late.missing[at], LATE_ROOTS + rows, 'missing once it left')
  }
  assert.ok(counted.has(0) && counted.size > 1, 'actors resident whole, and in part')
})

test('the levels laid for an actor whose hierarchy is not known are no fewer than any it can have', () => {
  const next = seeded(7)
  let tight = 0
  for (let k = 0; k < 400; k++) {
    // From one part to several hundred, over one level or as many as there are parts.
    const count = 1 + Math.floor(next() ** 3 * 300),
      levels = 1 + Math.floor(next() * count)
    const pages = Array.from({ length: count }, () => {
      const at = [next(), next(), next()].map((v) => 100 * v)
      return {
        ...{ min: at, max: at.map((v) => v + 1), level: Math.floor(next() * levels) },
        ...{ sphere: [...at, 1], lodError: 0, parentSphere: [...at, 2], parentError: 1 },
      }
    })
    const { nodes, stride } = cullingInPlace(pages),
      real = hierarchyLevelSizes(nodes, stride).length
    const laid = levelSizesOf({
      ...{ world: { elements: [] }, pages: [] },
      hlod: { cell: 0, layer: 1, late: { nodes: nodes.length / stride } },
    } as unknown as DagRoot).length
    assert.ok(laid >= real, `${count} parts over ${levels} levels: ${real} levels, ${laid} laid`)
    if (laid <= real + 1) tight++
  }
  assert.ok(tight > 0, 'laid close to what some have')
})

test('an actor whose records are not in takes no slot, waits for none, and draws nothing', async () => {
  const run = await seatsOf(seedOf(1), 1, 1, true),
    [cell] = run.cells
  run.seats.hold(cell)
  run.sync()
  assert.equal(run.slotOf(cell), -1)
  assert.equal(run.seats.waiting, 0, 'no more slots are owed for it')
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, []))
  run.come(cell)
  run.seats.hold(cell)
  run.sync()
  assert.equal(run.slotOf(cell), 0)
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, [cell]))
})

test('a world small enough to be packed whole keeps slots for actors whose records are not in', () => {
  const room = (late: boolean) => {
    const { roots, cut } = packings(seedOf(1), 1, 1, late)
    return atOnce(slotRoom(roots, cut.world!, { wanted: new Set(), room: 1e6, ahead: true }))
  }
  assert.equal(room(false), undefined)
  assert.ok(room(true)!.count > 0)
})
