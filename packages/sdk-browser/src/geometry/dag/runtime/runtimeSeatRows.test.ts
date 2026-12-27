// Which slots an actor takes: free ones in a row, as many as its clusters fill, whoever sat there; and
// when a packing's slots are owed more (`runtimeSeats.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { seeded } from '../../../session/world/loading/state.fixture.ts'
import { slotsOf } from '../pack/packSlots.ts'
import { packings } from '../pack/packSlots.fixture.ts'
import type { DagRoot } from '../types.ts'
import { seatsOf, seedOf, wholeDrawn } from './runtimeSeats.fixture.ts'

test('an actor takes free slots in a row only, whoever sat there; one of fewer takes what it cannot', async () => {
  let [torn, waits] = [0, 0]
  for (let seed = 1; torn < 5; seed++) {
    if (packings(seed, 1, 30).placementsOf.size < 4) continue
    const run = await seatsOf(seed, 16, 30),
      { seats, cut, cells } = run,
      next = seeded(seed),
      held = new Set<number>()
    for (let step = 0; step < 40; step++) {
      const cell = cells[Math.floor(next() * cells.length)]
      if (held.delete(cell)) seats.release(cell)
      else {
        held.add(cell)
        seats.hold(cell)
      }
      run.sync()
      run.sync()
      waits += seats.waiting
      const sat = cells.filter((at) => run.slotOf(at) >= 0)
      assert.ok(sat.every((at) => held.has(at)))
      assert.equal(sat.length + seats.waiting, held.size)
      assert.deepEqual(new Set(seats.cells()), held)
      // Each slot leads to one actor, no two across each other.
      const heads = sat.flatMap((at) => {
        const [w] = run.placementsOf.get(at)!
        return new Array(slotsOf(cut.worldSources[w] as DagRoot)).fill(run.slotOf(at))
      })
      assert.equal(
        cut.slots!.heads.filter((head, at) => head !== at).length,
        heads.length - sat.length,
      )
    }
    const sat = cells.filter((at) => run.slotOf(at) >= 0)
    assert.ok(run.sent(), `seed ${seed}`)
    assert.deepEqual(run.drawn(), wholeDrawn(run.world, sat), `seed ${seed}`)
    torn++
  }
  assert.ok(waits > 0, 'some waited')
})

test('more slots are owed before the last is taken, and none once the loaded cells ask fewer', async () => {
  const { cells, seats } = await seatsOf(seedOf(4), 4)
  seats.hold(cells[0])
  seats.hold(cells[1])
  seats.hold(cells[2])
  assert.equal(seats.owed, 0, 'three of four')
  seats.hold(cells[3])
  assert.deepEqual([seats.waiting, seats.owed], [0, 4], 'none waits yet')
  seats.hold(cells[3])
  seats.release(cells[0])
  assert.equal(seats.owed, 0)
  seats.hold(cells[0])
  assert.equal(seats.owed, 4, 'come back as it left')
})
