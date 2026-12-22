// The world's HLOD actors take the slots of a packing in turn. On generated worlds (`worldScenario`),
// whatever actors sat in the slots before, the kernel draws of the actors seated page for page what it
// draws of the world packed whole; no base ever moves, and the tables keep their length.
import test from 'node:test'
import assert from 'node:assert/strict'
import { UNSEATED } from '../../selection/placements.ts'
import { seeded } from '../../../session/world/loading/state.fixture.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { CELL_DRAW } from '../worlds/worldLinks.ts'
import type { DagRoot } from '../types.ts'
import { drawnBy, packings } from './packSlots.fixture.ts'
import { fitsSlot, seatActor, slotRoom, unseatActor } from './packSlots.ts'

test('whatever sat there before, an actor in a slot draws as packed whole; no base moves', () => {
  let [compared, swaps] = [0, 0]
  for (let seed = 1; swaps < 1000; seed++) {
    const world = packings(seed, 2),
      { s, whole, cut, placementsOf } = world,
      cells = [...placementsOf.keys()]
    if (cells.length < 3) continue
    const next = seeded(seed),
      sat: (number | undefined)[] = [undefined, undefined]
    assert.deepEqual(
      cut.pageIndex.baseOfRoot,
      whole.pageIndex.baseOfRoot,
      'the ranks of a whole one',
    )
    const lengths = [cut.nodes.length, cut.clusters.length, cut.coldWords.length, cut.shares.length]
    for (let k = 0; k < 20; k++, swaps++) {
      const at = Math.floor(next() * 2),
        free = cells.filter((cell) => !sat.includes(cell)),
        cell = free[Math.floor(next() * free.length)]
      if (sat[at] !== undefined) unseatActor(cut, at, placementsOf.get(sat[at]!)!)
      sat[at] = cell
      seatActor(cut, at, placementsOf.get(cell)!)
      for (const w of placementsOf.get(cell)!) cut.rootNodes[w] = cut.rootBases[w]
    }
    // The world whole draws the actors seated alone, the others' words down.
    for (const [cell, ws] of placementsOf)
      if (!sat.includes(cell)) for (const w of ws) whole.rootNodes[w] = NO_INDEX
    const drawn = drawnBy(cut, world)
    assert.deepEqual(drawn, drawnBy(whole, world), `seed ${seed}`)
    compared += sat.reduce<number>(
      (sum, cell) => sum + Number((s.states[cell!] & CELL_DRAW.hlod) !== 0),
      0,
    )
    assert.deepEqual(
      [cut.nodes.length, cut.clusters.length, cut.coldWords.length, cut.shares.length],
      lengths,
    )
    assert.deepEqual(cut.pageIndex.baseOfRoot, whole.pageIndex.baseOfRoot, 'no base moved')
    for (const [cell, ws] of placementsOf)
      for (const w of ws) assert.equal(cut.infoShift[w] === UNSEATED, !sat.includes(cell))
  }
  assert.ok(compared > 20, `${compared} actors drawn`)
})

test('an actor too large for a slot is refused, and nothing is written', () => {
  const { cut, placementsOf } = packings(2, 1),
    ws = placementsOf.values().next().value!,
    slot = cut.slots!.slots[0],
    root = cut.worldSources[ws[0]] as DagRoot
  assert.equal(fitsSlot(slot, root), true)
  assert.equal(fitsSlot({ ...slot, clusters: root.pages.length - 1 }, root), false)
  assert.equal(fitsSlot({ ...slot, nodes: 0 }, root), false)
  slot.nodes = 0
  const before = cut.nodes.slice()
  assert.throws(() => seatActor(cut, 0, ws), /SLOT_TOO_SMALL/)
  assert.deepEqual(cut.nodes, before)
  assert.equal(cut.infoShift[ws[0]], UNSEATED)
})

/** Cell `cell`'s actor, of `clusters` clusters and as many nodes. */
const actorOf = (clusters: number, cell: number) =>
  ({
    hlod: { cell, layer: 1 },
    pages: new Array(clusters).fill({}),
    culling: { nodes: new Float64Array(clusters), stride: 1 },
  }) as unknown as DagRoot

test('a class holds the actors of up to 64, 128, 256 … clusters, at its largest', () => {
  const roots = [1, 64, 65, 128, 129, 1000].map(actorOf)
  assert.deepEqual(
    slotRoom(roots, new Set(), 1)?.map(({ clusters }) => clusters),
    [64, 128, 129, 1000],
  )
})

test('the slots kept follow the cells loaded, and a world as small as its slots is packed whole', () => {
  const roots = Array.from({ length: 100 }, (_, cell) => actorOf(cell % 2 ? 60 : 200, cell))
  // Placed twice: an actor counts once.
  const twice = [...roots, ...roots]
  assert.deepEqual(slotRoom(twice, new Set(), 1300), [
    { clusters: 60, nodes: 60, count: 5 },
    { clusters: 200, nodes: 200, count: 5 },
  ])
  assert.deepEqual(
    slotRoom(twice, new Set([1, 3, 5, 7]), 1300)?.map(({ count }) => count),
    [8, 5],
  )
  assert.equal(slotRoom(twice), undefined, 'the least room holds it whole')
  assert.equal(slotRoom(twice, new Set(roots.keys()), 1300), undefined, 'every cell loaded')
})
